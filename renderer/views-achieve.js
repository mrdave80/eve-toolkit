'use strict';
/* Achievements: exploration progress from EVE's Local chat logs, and tours that route a pilot through the
 * systems they still need, keeping to the security they choose. */

const achState = { who: '*', data: null, tour: null, tourKey: 'amarr', sec: 'hs', from: '', locs: null, open: null, scanning: null };

async function tAchieve(stillCurrent) {
  const s = achState;
  const r = await api.ach.progress(s.who);
  if (stillCurrent && !stillCurrent()) return;
  if (!r.ok) return setContent(errorView(r));
  s.data = r.data;
  drawAchieve();
  if (!s.scores && api.ach.scores) api.ach.scores().then(x => { if (x.ok) { s.scores = x.data; if (state.view === 'tools' && state.toolsTab === 't-achieve') drawAchieve(); } });
  // First visit: read the whole chat log history once.
  if (!r.data.scan.fullScan && !s.scanning) achScan(true);
}

async function achScan(full) {
  const s = achState;
  s.scanning = { done: 0, total: 0 };
  drawAchieve();
  const r = await api.ach.scan(full);
  s.scanning = null;
  if (!r.ok) { toast(r.error, true); drawAchieve(); return; }
  if (r.data && r.data.added) toast(`${r.data.added} new system visit${r.data.added === 1 ? '' : 's'} read from ${fmtNum(r.data.files)} Local logs`);
  const p = await api.ach.progress(s.who); if (p.ok) s.data = p.data;
  if (state.view === 'tools' && state.toolsTab === 't-achieve') drawAchieve();
}
if (api.ach && api.ach.onScan) api.ach.onScan(p => { if (achState.scanning) { achState.scanning = p; const el = document.getElementById('ach-scan'); if (el) el.textContent = `Reading chat logs… ${fmtNum(p.done)} of ${fmtNum(p.total)}`; } });

const achPct = (d, t) => (t ? Math.floor(d / t * 1000) / 10 : 0);
function achBar(d, t) { return html`<div class="bar ${d >= t ? '' : 'gold'}"><i style="width:${Math.min(100, achPct(d, t))}%"></i></div>`; }

function drawAchieve() {
  const s = achState, d = s.data; if (!d) return;
  const names = [...new Set([...state.characters.map(c => c.name), ...d.pilots.map(p => p.name)])];
  const sc = d.scan;
  setContent(html`<div class="toolbar" style="margin-bottom:12px;flex-wrap:wrap;gap:10px">
      <select id="ach-who" class="crumb-select"><option value="*">All my pilots together</option>${names.map(n => { const p = d.pilots.find(x => x.name === n); return html`<option value="${n}" ${raw(n === s.who ? 'selected' : '')}>${n}${p ? ` (${fmtNum(p.systems)} systems)` : ''}</option>`; })}</select>
      <span class="dim" style="font-size:12.5px" id="ach-scan">${s.scanning ? 'Reading chat logs…' : sc.fullScan ? `${fmtNum(d.systems)} systems visited · logs read ${timeAgo(sc.lastScan)}` : 'Chat logs not read yet'}</span>
      <span style="flex:1"></span>
      <button class="btn btn-ghost" id="ach-rescan" ${raw(s.scanning ? 'disabled' : '')}>Read chat logs again</button></div>
    ${(s.scores || []).some(x => x.score !== null) ? html`<div class="panel" style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span class="dim" style="font-size:12.5px;margin-right:4px">Achievement score</span>
      ${s.scores.filter(x => x.score !== null).sort((a, b) => b.score - a.score).map(x => html`<span class="badge" title="${x.title ? 'Shows the title “' + x.title + '” in game' : 'No title picked in game'}"><img src="${portrait(x.id, 32)}" width="16" height="16" style="vertical-align:-3px;border-radius:3px" alt=""> ${x.name} · ★ ${fmtNum(x.score)}${x.title ? html` · “${x.title}”` : ''}</span>`)}</div>` : ''}
    ${s.who === '*' ? html`<div class="notice" style="margin-bottom:12px">Showing every pilot together. Achievements count per pilot in game, so pick a pilot above to see what they still need.</div>` : ''}
    <div class="grid grid-2" style="align-items:start">
      ${d.empires.map(e => html`<div class="panel ach-card"><div style="display:flex;align-items:center;gap:10px"><img src="https://images.evetech.net/corporations/${e.corp}/logo?size=64" width="36" height="36" alt="">
          <div style="flex:1"><div style="font-weight:600">${e.name}</div><div class="dim" style="font-size:12px">Every system in ${e.empire} space · ${e.regions.length} regions</div></div>
          <div style="text-align:right"><div class="num" style="font-size:18px">${fmtNum(e.done)} / ${fmtNum(e.total)}</div><div class="dim" style="font-size:12px">${achPct(e.done, e.total)}%</div></div></div>
        ${achBar(e.done, e.total)}
        ${e.left ? html`<div class="dim" style="font-size:12px;margin-top:6px">${fmtNum(e.left)} to go: <span style="color:${SEC_COLOR(0.9)}">${e.leftBySec.hs} high-sec</span> · <span style="color:${SEC_COLOR(0.3)}">${e.leftBySec.ls} low-sec</span>${e.leftBySec.ns ? html` · <span style="color:${SEC_COLOR(-0.5)}">${e.leftBySec.ns} null-sec</span>` : ''}</div>` : html`<div class="pos" style="font-size:12.5px;margin-top:6px">✓ Every system visited</div>`}
        ${s.open === e.key ? html`<div style="margin-top:8px">${e.regions.map(r => html`<div class="skill-row" style="font-size:12.5px"><span>${r.region}</span><span class="num ${r.done >= r.total ? 'pos' : ''}">${r.done} / ${r.total}</span></div>`)}</div>` : ''}
        <div class="row" style="gap:6px;margin-top:8px;justify-content:flex-start"><button class="btn btn-ghost" data-ach-regions="${e.key}" style="padding:2px 9px;font-size:12px">${s.open === e.key ? 'Hide regions' : 'Regions'}</button>
          ${e.left ? html`<button class="btn btn-ghost" data-ach-left="${e.key}" style="padding:2px 9px;font-size:12px">Systems left</button><button class="btn btn-primary" data-ach-tour="${e.key}" style="padding:2px 9px;font-size:12px">Plan a tour</button>` : ''}</div></div>`)}
    </div>
    <div class="grid grid-4" style="align-items:start;margin-top:4px">
      ${d.others.map(o => html`<div class="panel ach-card"><div style="display:flex;justify-content:space-between;gap:8px"><div><div style="font-weight:600">${o.name}</div><div class="dim" style="font-size:12px">${o.what}</div></div><div class="num" style="font-size:16px">${o.done} / ${o.total}</div></div>
        ${achBar(o.done, o.total)}
        ${o.key === 'yulai' && !o.done && o.systemId ? html`<div style="margin-top:8px"><button class="btn btn-ghost" data-ach-dest="${o.systemId}" style="padding:2px 9px;font-size:12px">Set destination: Yulai</button></div>` : ''}
        ${o.key === 'landmarks' ? (d.landmarksKnown ? html`<div class="dim" style="font-size:12px;margin-top:6px">${o.landmarks.filter(l => l.visited).length} of ${o.landmarks.length} landmark systems visited. In game, add Landmarks to your overview and warp to each one.</div>
            <div style="margin-top:8px"><button class="btn btn-ghost" data-ach-lm style="padding:2px 9px;font-size:12px">Landmarks</button> <button class="btn btn-primary" data-ach-tour="landmarks" style="padding:2px 9px;font-size:12px">Plan a tour</button></div>`
          : html`<div class="dim" style="font-size:12px;margin-top:6px">Refresh the game data (Settings → Game data) to list the landmarks.</div>`) : ''}
        ${o.key === 'stellar' && o.done < o.total ? html`<div class="dim" style="font-size:12px;margin-top:6px">Any empire tour below gets this on the way.</div>` : ''}</div>`)}
      <div class="panel ach-card"><div style="font-weight:600">${d.all.name}</div><div class="dim" style="font-size:12px">Every system in all four empires</div>
        <div class="num" style="font-size:16px;margin-top:4px">${fmtNum(d.all.done)} / ${fmtNum(d.all.total)} <span class="dim" style="font-size:12px">${achPct(d.all.done, d.all.total)}%</span></div>${achBar(d.all.done, d.all.total)}
        <div style="margin-top:8px"><button class="btn btn-primary" data-ach-tour="all4" style="padding:2px 9px;font-size:12px">Plan a tour</button></div></div>
    </div>
    <div id="ach-tour">${s.tour ? achTourHtml(s.tour) : ''}</div>
    <div class="dim" style="font-size:11.5px;margin-top:10px">Visits come from EVE's Local chat logs on this PC (EVE writes them while "Log chat to file" is on in EVE's chat settings), plus where your pilots are when EVE Toolkit checks. Visits from another PC, or from before your logs start, can be ticked by hand under Systems left. The in-game map also shows visited systems, updated after downtime.</div>`);

  $('#ach-who').onchange = async e => { s.who = e.target.value; s.tour = null; const r = await api.ach.progress(s.who); if (r.ok) { s.data = r.data; drawAchieve(); } };
  $('#ach-rescan').onclick = () => achScan(!d.scan.fullScan);
  document.querySelectorAll('[data-ach-regions]').forEach(b => b.onclick = () => { s.open = s.open === b.dataset.achRegions ? null : b.dataset.achRegions; drawAchieve(); });
  document.querySelectorAll('[data-ach-tour]').forEach(b => b.onclick = () => openAchTour(b.dataset.achTour));
  document.querySelectorAll('[data-ach-left]').forEach(b => b.onclick = () => openAchLeft(b.dataset.achLeft));
  document.querySelectorAll('[data-ach-dest]').forEach(b => b.onclick = () => setDestination(Number(b.dataset.achDest)));
  const lm = document.querySelector('[data-ach-lm]'); if (lm) lm.onclick = () => openAchLandmarks();
  wireAchTour();
}

function achName(key) {
  const d = achState.data; if (!d) return key;
  const e = d.empires.find(x => x.key === key); if (e) return e.name;
  const o = d.others.find(x => x.key === key); if (o) return o.name;
  return key === 'all4' ? 'All four empires' : key;
}

async function openAchTour(key) {
  const s = achState;
  s.tourKey = key;
  if (!s.locs) { const r = await api.ach.locations(); s.locs = r.ok ? r.data : []; }
  const here = s.locs.find(l => l.name === s.who) || s.locs[0];
  if (!s.from && here) s.from = here.system;
  openModal(`Plan a tour: ${achName(key)}`, html`<div class="muted" style="font-size:12.5px;margin-bottom:10px">Routes from where you are to the nearest system you still need, then the next nearest, and so on. Systems you pass through count as you go.</div>
    ${s.locs.length ? field('Start from', html`<select name="loc">${s.locs.map(l => html`<option value="${l.system}" ${raw(l.system === s.from ? 'selected' : '')}>${l.name}: ${l.system} (${(Math.round(l.security * 10) / 10).toFixed(1)})</option>`)}<option value="">Another system…</option></select>`) : ''}
    ${field('Or type a system', html`<input type="text" name="from" value="${s.locs.some(l => l.system === s.from) ? '' : s.from}" placeholder="e.g. Amarr" spellcheck="false">`)}
    ${field('Keep to', html`<select name="sec">${[['hs', 'High-sec only'], ['hsls', 'High-sec and low-sec (no null)'], ['any', 'Anywhere']].map(([k, l]) => html`<option value="${k}" ${raw(k === s.sec ? 'selected' : '')}>${l}</option>`)}</select>`)}
    ${field('Avoid systems', html`<input type="text" name="avoid" value="${s.avoid || 'Uedama, Niarja, Sivala'}" placeholder="Comma separated" spellcheck="false">`)}
    <div class="dim" style="font-size:12px">Uedama, Niarja and Sivala are well-known ganking spots; they're left out unless you clear the box.</div>`,
  { submit: 'Plan the tour', onSubmit: async v => {
    s.from = (v.from || '').trim() || v.loc || ''; s.sec = v.sec; s.avoid = v.avoid;
    if (!s.from) { toast('Pick where to start from.', true); return true; }
    const r = await api.ach.tour({ from: s.from, key, who: s.who, sec: s.sec, avoid: String(v.avoid || '').split(',').map(x => x.trim()).filter(Boolean) });
    if (!r.ok) { toast(r.error, true); return true; }
    s.tour = r.data; s.tour.name = achName(key);
    const el = $('#ach-tour'); if (el) { el.innerHTML = String(achTourHtml(s.tour)); wireAchTour(); el.scrollIntoView({ behavior: 'smooth' }); }
  } });
}

function achTourHtml(t) {
  const secName = { hs: 'high-sec only', hsls: 'no null-sec', any: 'anywhere' }[t.sec];
  return html`<div class="panel" style="margin-top:14px"><div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">Tour: ${t.name}</h3><span class="dim" style="font-size:12.5px">from ${t.from.name}, ${secName}</span></div>
    <div class="grid grid-4" style="margin:12px 0">${stat('Stops', fmtNum(t.legs.length), `${fmtNum(t.covered)} systems covered`)}${stat('Jumps', fmtNum(t.jumps), t.legs.length ? `about ${fmtDuration(t.jumps * 60000, true)} at a minute a jump` : '')}
      ${stat('Left after this', fmtNum(t.remaining + t.skipped), t.skipped ? `${fmtNum(t.skipped)} outside ${secName}` : t.remaining ? 'not reachable this way' : 'all covered', t.remaining + t.skipped ? 'gold' : 'pos')}${stat('Still needed', fmtNum(t.totalLeft))}</div>
    ${t.skipped ? html`<div class="notice" style="margin-bottom:10px">${fmtNum(t.skipped)} systems need ${t.sec === 'hs' ? 'low-sec or null-sec' : 'null-sec'} travel, for example ${t.skippedSample.slice(0, 6).join(', ')}. Plan them separately with a wider setting when you're ready.</div>` : ''}
    ${t.legs.length ? html`<div class="toolbar" style="margin-bottom:10px"><button class="btn btn-primary" data-ach-send="1">⌁ Send the next stops to EVE</button><button class="btn btn-ghost" data-ach-copy>Copy the stop list</button><span class="dim" style="font-size:12px">Sends every system on the way (up to 60), so autopilot can't take another route.</span></div>
    <div class="panel" style="padding:0;max-height:440px;overflow:auto"><table><thead><tr><th>#</th><th>Stop</th><th>Sec</th><th>Region</th><th class="right">Jumps</th><th>Also passes</th></tr></thead><tbody>
      ${t.legs.map((l, i) => html`<tr><td class="dim">${i + 1}</td><td><b><a href="#" data-system="${l.to}" style="color:inherit">${l.name}</a></b></td><td>${secBadge(l.security)}</td><td class="muted">${l.region}</td><td class="right num">${l.jumps}</td><td class="dim" style="font-size:12px">${l.alsoVisits.join(', ')}</td></tr>`)}</tbody></table></div>` : emptyBox('Nothing to visit inside these limits.')}</div>`;
}
function wireAchTour() {
  const t = achState.tour; if (!t) return;
  const b = document.querySelector('[data-ach-send]');
  if (b) b.onclick = async () => {
    const ids = []; for (const l of t.legs) { for (const id of l.path) { if (ids.length >= 60) break; ids.push(id); } if (ids.length >= 60) break; }
    const charId = await pickUiPilot('waypoint'); if (!charId) return;
    const r = await api.ui.waypoints(charId, ids);
    toast(r.ok ? `Sent ${r.data.sent} jumps to ${r.data.pilot}. Plan the tour again from where you end up for the next part.` : r.error, !r.ok);
  };
  const c = document.querySelector('[data-ach-copy]'); if (c) c.onclick = async () => { await api.copy(t.legs.map((l, i) => `${i + 1}. ${l.name} (${l.region}, ${l.jumps}j)`).join('\n')); toast('Stop list copied'); };
}

async function openAchLeft(key) {
  const s = achState;
  const r = await api.ach.targets(key, s.who); if (!r.ok) return toast(r.error, true);
  const by = {}; for (const x of r.data) (by[x.region] = by[x.region] || []).push(x);
  const canMark = s.who !== '*';
  openModal(`${achName(key)}: ${fmtNum(r.data.length)} systems left`, html`<input type="search" id="al-q" placeholder="Filter systems" style="width:100%;margin-bottom:8px">
    ${canMark ? html`<div class="dim" style="font-size:12px;margin-bottom:8px">Tick a system you've visited from another PC or before your logs started.</div>` : html`<div class="dim" style="font-size:12px;margin-bottom:8px">Pick a pilot to tick systems off by hand.</div>`}
    <div id="al-list" style="max-height:420px;overflow:auto">${Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([reg, list]) => html`<div class="al-reg"><div class="mh" style="margin:8px 0 4px">${reg} <span class="dim">${list.length}</span></div>
      <div class="al-grid">${list.sort((a, b) => a.name.localeCompare(b.name)).map(x => html`<label class="check al-sys" data-n="${x.name.toLowerCase()}" style="margin:0">${canMark ? html`<input type="checkbox" data-al="${x.id}">` : ''} ${x.name} ${secBadge(x.security)}</label>`)}</div></div>`)}</div>`, { wide: true });
  $('#al-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); document.querySelectorAll('.al-sys').forEach(el => { el.style.display = !q || el.dataset.n.includes(q) ? '' : 'none'; }); };
  document.querySelectorAll('[data-al]').forEach(c => c.onchange = async () => { const r2 = await api.ach.mark(s.who, Number(c.dataset.al), c.checked); if (r2.ok) s.data = r2.data; });
  // Redraw the cards when the window closes, so ticks show.
  new MutationObserver((_, ob) => { if (!document.getElementById('modal')) { ob.disconnect(); if (state.view === 'tools' && state.toolsTab === 't-achieve') drawAchieve(); } }).observe(document.body, { childList: true });
}

function openAchLandmarks() {
  const o = achState.data.others.find(x => x.key === 'landmarks');
  openModal('Historic Wanderer: landmarks', html`<div class="muted" style="font-size:12.5px;margin-bottom:8px">Landmarks listed in CCP's game data, with the system each is in. The achievement counts landmark sites you visit: in game, add Landmarks to your overview, warp to each and stay a moment. A tick here means you've been in the system, not that you warped to the site.</div>
    <div style="max-height:460px;overflow:auto"><table><thead><tr><th></th><th>Landmark</th><th>System</th><th>Region</th><th></th></tr></thead><tbody>
    ${o.landmarks.map(l => html`<tr title="${l.description}"><td>${l.visited ? html`<span class="pos">✓</span>` : ''}</td><td>${l.name}</td><td>${l.system} ${secBadge(l.security)}</td><td class="muted">${l.region}</td><td><button class="btn btn-ghost" data-lm-dest="${l.systemId}" style="padding:1px 8px;font-size:11.5px">Set destination</button></td></tr>`)}</tbody></table></div>`, { wide: true });
  document.querySelectorAll('[data-lm-dest]').forEach(b => b.onclick = () => setDestination(Number(b.dataset.lmDest)));
}
