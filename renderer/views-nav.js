'use strict';
/* Navigation tools: route planner, jump planner, universe status. */

try { var _rtAv = JSON.parse(localStorage.getItem('routeAvoid') || 'null'); } catch { _rtAv = null; }
const navState = { from: '', to: '', pref: 'shortest', avoid: (_rtAv && _rtAv.avoid) || '', avoidAreas: (_rtAv && _rtAv.avoidAreas) || '', avoidSec: (_rtAv && _rtAv.avoidSec) || [], avoidKills: (_rtAv && _rtAv.avoidKills) || 0, wormholes: true, thera: true, jfrom: '', jto: '', ship: 'Carrier / Dreadnought / FAX', jdc: 5, javoid: '' };
const SEC_COLOR = s => { const r = Math.round(s * 10) / 10; return r >= 0.9 ? '#2fefef' : r >= 0.7 ? '#48f048' : r >= 0.5 ? '#c5f05a' : r >= 0.3 ? '#e8b64c' : r > 0 ? '#ed8936' : '#f56565'; };
const secBadge = s => html`<span class="num" style="color:${SEC_COLOR(s)}">${(Math.round(s * 10) / 10).toFixed(1)}</span>`;

async function fillFromPilots(inputId) {
  const r = await api.nav.pilotLocations();
  if (!r.ok || !r.data.length) return toast('Could not read pilot locations.', true);
  const box = document.createElement('div');
  openModal('Use a pilot\'s location', html`${r.data.map(p => html`<button type="button" class="btn btn-ghost" style="display:block;width:100%;text-align:left;margin-bottom:6px" data-pick-sys="${p.system || ''}">${charImg(p.id, 20)}${p.name}: <b>${p.system || 'unknown'}</b></button>`)}`);
  document.querySelectorAll('[data-pick-sys]').forEach(b => b.onclick = () => { $(inputId).value = b.dataset.pickSys; closeModal(); });
}


// ---------- Places: search systems, stations and structures, favourites ----------
const PLACE_ICON = { system: '✦', station: '⌂', structure: '◈' };
const placeItems = it => it ? (it.stacks !== undefined ? `${fmtNum(it.stacks)} item${it.stacks === 1 ? '' : 's'}${it.places ? ` in ${it.places} place${it.places === 1 ? '' : 's'}` : ''}${it.value ? ' · ' + fmtCompact(it.value) : ''}` : '') : '';

/** Autocomplete for a route field. onPick(place) gets { kind, id, systemId, name, system }. */
function attachPlaceSearch(input, onPick) {
  const wrap = document.createElement('div'); wrap.className = 'srch-wrap'; wrap.style.flex = '1';
  input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
  const list = document.createElement('div'); list.className = 'srch-list place-list'; list.hidden = true; wrap.appendChild(list);
  let timer, items = [], idx = -1, seq = 0;
  const show = () => {
    list.innerHTML = items.map((it, i) => `<div class="srch-item ${i === idx ? 'on' : ''}" data-i="${i}" style="align-items:flex-start">
      <span style="width:16px;text-align:center;color:var(--${it.fav ? 'gold' : 'accent'})">${it.fav ? '★' : PLACE_ICON[it.kind] || '•'}</span>
      <span style="flex:1;min-width:0"><span>${esc(it.name)}</span><span class="dim" style="display:block;font-size:11px">${it.kind === 'system' ? esc(it.region || '') : esc(it.system || '')} ${it.security !== undefined && it.security !== null ? (Math.round(it.security * 10) / 10).toFixed(1) : ''}</span></span>
      ${it.items ? `<span class="badge accent" style="white-space:nowrap" title="Your items here">${esc(placeItems(it.items))}</span>` : ''}</div>`).join('') || '<div class="srch-item dim">No matches</div>';
    list.hidden = false;
    list.querySelectorAll('[data-i]').forEach(el => el.onmousedown = e => { e.preventDefault(); pick(items[+el.dataset.i]); });
  };
  const pick = it => { if (!it) return; list.hidden = true; input.value = it.name; onPick(it); };
  const load = async () => {
    const my = ++seq; const r = await api.places.search(input.value.trim());
    if (my !== seq) return;
    if (!r.ok) { list.innerHTML = `<div class="srch-item neg">${esc(r.error)}</div>`; list.hidden = false; return; }
    items = r.data; idx = items.length ? 0 : -1; if (items.length || input.value.trim().length >= 2) show(); else list.hidden = true;
  };
  input.addEventListener('input', () => { onPick(null); clearTimeout(timer); timer = setTimeout(load, 160); });
  input.addEventListener('focus', () => { if (!input.value.trim()) load(); });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { idx = Math.min(items.length - 1, idx + 1); show(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); show(); e.preventDefault(); }
    else if (e.key === 'Enter') { pick(items[idx]); e.preventDefault(); }
    else if (e.key === 'Escape') list.hidden = true;
  });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
}

/** Pick a station in a system, with your items at each. */
async function openStationPicker(systemName, onPick) {
  if (!systemName) return toast('Type a system first.', true);
  openModal(`Stations in ${systemName}`, html`<div id="sp-body">${loadingView('Loading stations…')}</div>`);
  const r = await api.places.stations(systemName);
  const body = document.getElementById('sp-body');
  if (!body) return;
  if (!r.ok) { body.innerHTML = String(errorView(r)); return; }
  const d = r.data;
  body.innerHTML = String(html`${d.places.length ? html`<div style="display:grid;gap:6px">${d.places.map((p, i) => html`<button type="button" class="btn btn-ghost" style="display:flex;gap:10px;align-items:center;text-align:left;width:100%" data-sp="${i}">
      <span style="color:var(--accent)">${PLACE_ICON[p.kind]}</span><span style="flex:1">${p.name}</span>${p.items ? html`<span class="badge accent">${placeItems(p.items)}</span>` : html`<span class="dim" style="font-size:12px">no items</span>`}</button>`)}</div>` : emptyBox('No stations in this system.')}`);
  body.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => { const p = d.places[+b.dataset.sp]; closeModal(); onPick({ ...p, system: d.system, security: d.security }); });
}

async function drawRouteFavs() {
  const box = $('#rt-favs'); if (!box) return;
  const r = await api.places.favs(); const list = r.ok ? r.data : [];
  box.innerHTML = String(list.length ? html`<div class="dim" style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px">Favourites</div><div style="display:flex;flex-wrap:wrap;gap:5px">${list.map(f => html`<span class="badge" style="display:inline-flex;gap:6px;align-items:center;cursor:pointer;padding:3px 8px" title="${f.name}${f.items ? ' · ' + placeItems(f.items) : ''}">
      <span data-fav-to="${f.kind}:${f.id}">★ ${f.label || f.name.split(' - ')[0]}${f.kind !== 'system' ? html` <span class="dim">${f.kind === 'station' ? '⌂' : '◈'}</span>` : ''}</span>
      <span class="dim" data-fav-from="${f.kind}:${f.id}" title="Use as start">⇤</span><span class="dim" data-fav-del="${f.kind}:${f.id}" title="Remove">✕</span></span>`)}</div>` : html`<div class="dim" style="font-size:12px">Pick a system or station and press ☆ to save it as a favourite.</div>`);
  const find = k => list.find(f => `${f.kind}:${f.id}` === k);
  box.querySelectorAll('[data-fav-to]').forEach(el => el.onclick = () => { const f = find(el.dataset.favTo); setRoutePlace('to', f); });
  box.querySelectorAll('[data-fav-from]').forEach(el => el.onclick = () => { const f = find(el.dataset.favFrom); setRoutePlace('from', f); });
  box.querySelectorAll('[data-fav-del]').forEach(el => el.onclick = async () => { const [k, id] = el.dataset.favDel.split(':'); await api.places.removeFav(k, Number(id)); drawRouteFavs(); });
}

function setRoutePlace(which, p) {
  navState[which + 'Place'] = p || null;
  const inp = $('#rt-' + which); if (inp && p) inp.value = p.name;
  const hint = $('#rt-' + which + '-hint');
  if (hint) hint.innerHTML = String(p && p.kind !== 'system' ? html`<span class="dim" style="font-size:11.5px">${p.kind === 'station' ? 'Station' : 'Structure'} in <b>${p.system}</b>${p.items ? ' · your items: ' + placeItems(p.items) : ''}</span>` : p && p.items ? html`<span class="dim" style="font-size:11.5px">Your items here: ${placeItems(p.items)}</span>` : '');
}
const routeSystemOf = (which, typed) => { const p = navState[which + 'Place']; return p && p.name === typed ? (p.system || p.name) : typed; };

async function tRoute() {
  const n = navState;
  { const jb = await api.bridges.list(); navState.jbCount = jb.ok ? jb.data.length : 0; }
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Route</h3>
      <div id="rt-favs" style="margin-bottom:10px"></div>
      ${field('From', html`<div style="display:flex;gap:6px"><input type="text" id="rt-from" value="${n.from}" placeholder="System or station, e.g. Jita" autocomplete="off"><button class="btn btn-ghost" id="rt-me" title="Use a pilot's location">⌖</button><button class="btn btn-ghost" id="rt-fav-from" title="Save as a favourite">☆</button></div><div id="rt-from-hint"></div>`)}
      ${field('To', html`<div style="display:flex;gap:6px"><input type="text" id="rt-to" value="${n.to}" placeholder="System or station, e.g. Amarr" autocomplete="off"><button class="btn btn-ghost" id="rt-st" title="Pick a station in this system">⌂</button><button class="btn btn-ghost" id="rt-fav-to" title="Save as a favourite">☆</button><button class="btn btn-ghost" id="rt-swap" title="Swap start and destination">⇅</button></div><div id="rt-to-hint"></div>`)}
      ${field('Preference', html`<select id="rt-pref">${[['shortest', 'Shortest'], ['safer', 'Safer (prefer high-sec)'], ['hsonly', 'High-sec only'], ['nonull', 'No null-sec'], ['less', 'Less secure (avoid high-sec)']].map(([k, l]) => html`<option value="${k}" ${raw(n.pref === k ? 'selected' : '')}>${l}</option>`)}</select>`)}
      ${field('Avoid systems', html`<textarea id="rt-avoid" rows="3" class="mono-area" style="width:100%" placeholder="One per line, e.g. Uedama, Niarja">${n.avoid}</textarea>`)}
      ${field('Avoid regions or constellations', html`<input type="text" id="rt-avoid-areas" value="${n.avoidAreas}" placeholder="e.g. Black Rise, Kinakka">`)}
      <div class="dim" style="font-size:12px;margin:-4px 0 6px">Avoid security</div>
      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:6px">${[['ls', 'Low-sec'], ['ns', 'Null-sec'], ['wh', 'Wormhole space']].map(([k, l]) => html`<label class="check" style="margin:0"><input type="checkbox" data-rt-sec="${k}" ${raw(n.avoidSec.includes(k) ? 'checked' : '')}> ${l}</label>`)}</div>
      ${field('Avoid systems with recent kills', html`<select id="rt-kills" class="crumb-select">${[[0, 'Off'], [3, '3+ ship kills in the last hour'], [5, '5+ ship kills in the last hour'], [10, '10+ ship kills in the last hour'], [20, '20+ ship kills in the last hour']].map(([v, l]) => html`<option value="${v}" ${raw(Number(n.avoidKills) === v ? 'selected' : '')}>${l}</option>`)}</select>`)}
      ${checkbox('rt-wh', 'Use wormholes from my maps (not critical-mass ones)', n.wormholes)}
      ${checkbox('rt-thera', 'Use Thera & Turnur connections (EVE-Scout)', n.thera)}
      <div style="display:flex;align-items:center;gap:8px">${checkbox('rt-jb', `Use our jump bridges (${navState.jbCount ?? 0})`, n.bridges)}<button type="button" class="btn btn-ghost" style="padding:2px 8px;font-size:12px;margin-bottom:8px" id="rt-jbm">Manage</button></div>
      ${checkbox('rt-safe', 'Check the route for gate camps and ganking', n.safety !== false)}
      ${field('Look back', html`<select id="rt-hours" class="crumb-select">${[[1, 'Last hour (fast: hot systems only)'], [2, 'Last 2 hours (checks every system)'], [3, 'Last 3 hours (checks every system)']].map(([v, l]) => html`<option value="${v}" ${raw((n.hours || 1) === v ? 'selected' : '')}>${l}</option>`)}</select>`)}
      <button class="btn btn-primary" id="rt-go" style="width:100%">Find route</button></div>
    <div id="rt-out">${emptyBox('Plan a route across stargates, your mapped wormhole chain and public Thera/Turnur connections.')}</div></div>`);
  $('#rt-me').onclick = () => fillFromPilots('#rt-from');
  $('#rt-jbm').onclick = () => manageBridges();
  api.places.prepare();
  attachPlaceSearch($('#rt-from'), p => setRoutePlace('from', p));
  attachPlaceSearch($('#rt-to'), p => setRoutePlace('to', p));
  setRoutePlace('from', n.fromPlace && n.fromPlace.name === n.from ? n.fromPlace : null);
  setRoutePlace('to', n.toPlace && n.toPlace.name === n.to ? n.toPlace : null);
  drawRouteFavs();
  $('#rt-st').onclick = () => openStationPicker(routeSystemOf('to', $('#rt-to').value.trim()), p => setRoutePlace('to', p));
  $('#rt-swap').onclick = () => { const a = $('#rt-from').value, b = $('#rt-to').value, pa = navState.fromPlace, pb = navState.toPlace; $('#rt-from').value = b; $('#rt-to').value = a; setRoutePlace('from', pb); setRoutePlace('to', pa); };
  const saveFav = async which => {
    const typed = $('#rt-' + which).value.trim(); let p = navState[which + 'Place'];
    if (!p || p.name !== typed) { const id = typed ? await api.nav.systemId(typed) : null; if (!id || !id.ok || !id.data) return toast('Pick a system or station from the list first.', true); p = { kind: 'system', id: id.data, systemId: id.data, name: typed }; }
    const r = await api.places.addFav(p); toast(r.ok ? `★ ${p.name} saved` : r.error, !r.ok); drawRouteFavs();
  };
  $('#rt-fav-from').onclick = () => saveFav('from');
  $('#rt-fav-to').onclick = () => saveFav('to');
  $('#rt-go').onclick = async () => {
    Object.assign(n, { from: $('#rt-from').value.trim(), to: $('#rt-to').value.trim(), pref: $('#rt-pref').value, avoid: $('#rt-avoid').value, avoidAreas: $('#rt-avoid-areas').value, avoidSec: [...document.querySelectorAll('[data-rt-sec]')].filter(c => c.checked).map(c => c.dataset.rtSec), avoidKills: Number($('#rt-kills').value), wormholes: document.querySelector('[name="rt-wh"]').checked, thera: document.querySelector('[name="rt-thera"]').checked, bridges: document.querySelector('[name="rt-jb"]').checked, safety: document.querySelector('[name="rt-safe"]').checked, hours: Number($('#rt-hours').value) });
    const out = $('#rt-out'); out.innerHTML = String(loadingView('Routing…'));
    try { localStorage.setItem('routeAvoid', JSON.stringify({ avoid: n.avoid, avoidAreas: n.avoidAreas, avoidSec: n.avoidSec, avoidKills: n.avoidKills })); } catch {}
    const areas = n.avoidAreas.split(/[\n,]/).map(x => x.trim()).filter(Boolean);
    const r = await api.nav.route(routeSystemOf('from', n.from), routeSystemOf('to', n.to), { pref: n.pref, avoid: n.avoid.split(/[\n,]/).map(x => x.trim()).filter(Boolean), avoidRegions: areas, avoidConstellations: areas, avoidSec: n.avoidSec, avoidKills: n.avoidKills, wormholes: n.wormholes, thera: n.thera, bridges: n.bridges });
    if (!r.ok) { out.innerHTML = String(errorView(r)); return; }
    const d = r.data;
    const danger = d.path.filter(p => p.kills >= 5);
    out.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:16px">${stat('Jumps', d.jumps, `${d.from.name} → ${d.to.name}`)}${stat('Security', `${d.hs} HS · ${d.ls} LS · ${d.ns} NS`)}
        ${stat('Shortcuts used', d.shortcuts, d.shortcuts ? 'Wormhole / Thera hops' : 'Gates only')}${stat('Hot systems', danger.length, '5+ kills in the last hour', danger.length ? 'neg' : 'pos')}</div>
      ${d.avoided && (d.avoided.regions.length || d.avoided.sec.length || d.avoided.kills) ? html`<div class="dim" style="font-size:12px;margin:-8px 0 12px">Avoiding ${[d.avoided.regions.length ? d.avoided.regions.join(', ') : '', d.avoided.sec.length ? d.avoided.sec.map(x => ({ ls: 'low-sec', ns: 'null-sec', wh: 'wormhole space' })[x]).join(', ') : '', d.avoided.kills ? `${d.avoided.hot} system${d.avoided.hot === 1 ? '' : 's'} with ${d.avoided.kills}+ kills` : ''].filter(Boolean).join(' · ')}.</div>` : ''}
      <div id="rt-safety"></div>
      <div class="route-strip">${d.path.map(p => html`<span class="rs" style="background:${SEC_COLOR(p.security)}" title="${p.name} ${p.security.toFixed(1)}${p.kills ? ' · ' + p.kills + ' kills' : ''}"></span>`)}</div>
      <div class="panel" style="padding:0"><table><thead><tr><th>#</th><th>System</th><th>Sec</th><th>Region</th><th>Via</th><th class="right">Kills (1h)</th><th class="right">NPC</th></tr></thead><tbody>
        ${d.path.map((p, i) => { const cells = html`<td class="dim">${i}</td><td><b><a href="#" data-system="${p.id}" style="color:inherit">${p.name}</a></b> <span class="rt-flag"></span></td><td>${secBadge(p.security)}</td><td class="muted">${p.region}</td>
          <td>${p.via === 'wormhole' ? html`<span class="badge accent">${p.viaLabel}</span>` : p.via === 'thera' ? html`<span class="badge" style="color:var(--purple);border-color:var(--purple)">${p.viaLabel}</span>` : p.via === 'bridge' ? html`<span class="badge gold">${p.viaLabel}</span>` : p.via ? raw('<span class="dim">gate</span>') : ''}</td>
          <td class="right num ${p.kills >= 5 ? 'neg' : p.kills ? 'gold' : 'dim'}">${p.kills || ''}</td><td class="right num dim">${p.npc || ''}</td>`;
          return p.kills ? xRow('rk' + p.id, cells, '', 7, { cls: p.kills >= 5 ? 'hot' : '', attrs: `data-rt-row="${p.id}"`, title: 'Click to see what died here', load: () => routeSystemKills(p) }) : html`<tr data-rt-row="${p.id}">${cells}</tr>`; })}</tbody></table></div>
      <div class="toolbar" style="margin-top:10px"><button class="btn btn-primary" id="rt-send">⌁ Send route to EVE</button><button class="btn btn-ghost" id="rt-dest">Set destination only</button><button class="btn btn-ghost" id="rt-copy">Copy system list</button></div>`);
    xOpenLazy();
    const toSt = navState.toPlace && navState.toPlace.name === n.to && navState.toPlace.kind !== 'system' ? navState.toPlace : null;
    const pathOut = toSt ? [...d.path.slice(0, -1), { ...d.path[d.path.length - 1], id: toSt.id }] : d.path;
    $('#rt-send').onclick = () => sendWaypoints(pathOut);
    $('#rt-dest').onclick = () => setDestination(toSt ? toSt.id : d.to.id);
    $('#rt-copy').onclick = () => api.copy(d.path.map(p => p.name).join('\n')).then(() => toast('Copied'));
    navState.lastRoute = d;
    api.overlay.setRoute({ path: d.path, from: d.from.name, to: d.to.name });
    if (n.safety) runRouteCheck(d, n.hours || 1);
    else $('#rt-safety').innerHTML = String(html`<div class="toolbar"><button class="btn btn-ghost" id="rt-check">Check route for gate camps and ganking</button></div>`), $('#rt-check').onclick = () => runRouteCheck(d, n.hours || 1);
  };
}

async function tJump() {
  const n = navState;
  Object.assign(n, { jpilot: n.jpilot ?? '', jhull: n.jhull ?? null, jfc: n.jfc ?? 4, jfs: n.jfs ?? 4, jmode: n.jmode || 'balanced', jdock: n.jdock || 'prefer', jgates: n.jgates ?? 0, jgsec: n.jgsec || 'hs', jkills: n.jkills ?? 0 });
  const [ships, hullsR] = await Promise.all([api.nav.ships(), api.nav.jumpHulls ? api.nav.jumpHulls() : Promise.resolve({ ok: false })]);
  const hulls = hullsR.ok ? hullsR.data : [];
  if (hulls.length && !hulls.some(h => h.id === n.jhull)) n.jhull = (hulls.find(h => h.jf) || hulls[0]).id;
  const groups = [...new Set(hulls.map(h => h.group))];
  const lv = (id, v, label) => field(label, html`<select id="${id}">${[0, 1, 2, 3, 4, 5].map(l => html`<option value="${l}" ${raw(l === Number(v) ? 'selected' : '')}>${ROMAN[l] || '0'}</option>`)}</select>`);
  const sel = (id, v, opts) => html`<select id="${id}">${opts.map(([k, l]) => html`<option value="${k}" ${raw(String(k) === String(v) ? 'selected' : '')}>${l}</option>`)}</select>`;
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Jump route</h3>
      ${field('From', html`<div style="display:flex;gap:6px"><input type="text" id="jp-from" value="${n.jfrom}"><button class="btn btn-ghost" id="jp-me" title="Use a pilot's location">⌖</button></div>`)}
      ${field('To', html`<input type="text" id="jp-to" value="${n.jto}">`)}
      ${field('Pilot', html`<select id="jp-pilot"><option value="">Type my skills below</option>${state.characters.filter(c => !c.needsReauth).map(c => html`<option value="${c.id}" ${raw(String(c.id) === String(n.jpilot) ? 'selected' : '')}>${c.name}</option>`)}</select>`, 'Uses that pilot’s jump skills, and the hull they’re sitting in')}
      ${hulls.length ? field('Ship', html`<select id="jp-hull">${groups.map(g => html`<optgroup label="${g}">${hulls.filter(h => h.group === g).map(h => html`<option value="${h.id}" ${raw(h.id === Number(n.jhull) ? 'selected' : '')}>${h.name} · ${h.range} LY · ${h.fuel.replace(' Isotopes', '')}</option>`)}</optgroup>`)}</select>`)
        : field('Ship', html`<select id="jp-ship">${(ships.ok ? ships.data : []).map(s => html`<option ${raw(s === n.ship ? 'selected' : '')}>${s}</option>`)}</select>`, 'Refresh the game data for every hull with its fuel')}
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px" id="jp-skills">${lv('jp-jdc', n.jdc, 'Calibration')}${lv('jp-jfc', n.jfc, 'Fuel cons.')}${lv('jp-jfs', n.jfs, 'JF skill')}</div>
      <div class="dim" id="jp-pilot-note" style="font-size:12px;margin:-4px 0 8px"></div>
      ${field('Route', sel('jp-mode', n.jmode, [['fewest', 'Fewest jumps'], ['balanced', 'Balanced'], ['fuel', 'Least fuel']]))}
      ${field('Stops', sel('jp-dock', n.jdock, [['prefer', 'Prefer systems with a station'], ['only', 'Only systems with a station'], ['any', 'Anywhere']]))}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Gates at each end', sel('jp-gates', n.jgates, [[0, 'None'], [2, 'Up to 2'], [4, 'Up to 4'], [6, 'Up to 6'], [10, 'Up to 10']]))}${field('Gate through', sel('jp-gsec', n.jgsec, [['hs', 'High-sec'], ['hsls', 'High and low-sec']]))}</div>
      ${field('Avoid systems', html`<textarea id="jp-avoid" rows="2" class="mono-area" style="width:100%">${n.javoid}</textarea>`)}
      ${field('Avoid recent kills', sel('jp-kills', n.jkills, [[0, 'Off'], [3, '3+ kills in the last hour'], [5, '5+ kills'], [10, '10+ kills']]))}
      <button class="btn btn-primary" id="jp-go" style="width:100%">Plan jumps</button>
      <button class="btn btn-ghost" id="jp-range" style="width:100%;margin-top:8px">Show systems in range of "From"</button></div>
    <div id="jp-out">${emptyBox('Plan a jump route for a jump freighter, carrier, black ops or Rorqual: fewest jumps or least fuel, stops you can dock at, gates at either end, isotopes and their cost.')}</div></div>`);
  $('#jp-me').onclick = () => fillFromPilots('#jp-from');
  const pilotNote = async () => {
    const id = $('#jp-pilot').value, note = $('#jp-pilot-note');
    $('#jp-skills').style.opacity = id ? '.5' : '';
    document.querySelectorAll('#jp-skills select').forEach(x => x.disabled = !!id);
    if (!id) { note.textContent = ''; return; }
    note.textContent = 'Reading skills…';
    const r = await api.nav.jumpPilot(id);
    if (!r.ok) { note.textContent = r.error; return; }
    const p = r.data;
    if (p.skillsKnown) { $('#jp-jdc').value = p.jdc; $('#jp-jfc').value = p.jfc; $('#jp-jfs').value = p.jf; }
    const h = hulls.find(x => x.id === p.shipTypeId);
    if (h && $('#jp-hull')) $('#jp-hull').value = h.id;
    note.textContent = (p.skillsKnown ? `Calibration ${ROMAN[p.jdc]}, Fuel Conservation ${ROMAN[p.jfc]}, Jump Freighters ${ROMAN[p.jf]}` : 'Couldn’t read skills') + (h ? ` · in a ${h.name}` : '');
  };
  $('#jp-pilot').onchange = pilotNote; if (n.jpilot) pilotNote();
  const read = () => Object.assign(n, { jfrom: $('#jp-from').value.trim(), jto: $('#jp-to').value.trim(), ship: $('#jp-ship') ? $('#jp-ship').value : n.ship, jhull: $('#jp-hull') ? Number($('#jp-hull').value) : null,
    jpilot: $('#jp-pilot').value, jdc: Number($('#jp-jdc').value), jfc: Number($('#jp-jfc').value), jfs: Number($('#jp-jfs').value), jmode: $('#jp-mode').value, jdock: $('#jp-dock').value,
    jgates: Number($('#jp-gates').value), jgsec: $('#jp-gsec').value, jkills: Number($('#jp-kills').value), javoid: $('#jp-avoid').value });
  $('#jp-go').onclick = async () => {
    read();
    const out = $('#jp-out'); out.innerHTML = String(loadingView('Calculating jump chain…'));
    const r = await api.nav.jump(n.jfrom, n.jto, { ship: n.ship, hullId: n.jhull, charId: n.jpilot ? Number(n.jpilot) : null, jdc: n.jdc, jfc: n.jfc, jf: n.jfs, mode: n.jmode, dock: n.jdock,
      gates: n.jgates, gateSec: n.jgsec, avoidKills: n.jkills, avoid: n.javoid.split(/[\n,]/).map(x => x.trim()).filter(Boolean) });
    if (!r.ok) { out.innerHTML = String(errorView(r)); return; }
    drawJumpPlan(r.data);
  };
  $('#jp-range').onclick = async () => {
    read();
    const out = $('#jp-out'); out.innerHTML = String(loadingView('Finding systems in range…'));
    const h = hulls.find(x => x.id === n.jhull);
    const base = h ? h.range : { 'Carrier / Dreadnought / FAX': 3.5, 'Supercarrier / Titan': 3.0, 'Black Ops': 4.0, 'Jump Freighter': 5.0, 'Rorqual': 5.0, 'Lancer Dreadnought': 3.5 }[n.ship] || 3.5;
    const ly = base * (1 + 0.2 * n.jdc);
    const r = await api.nav.range(n.jfrom, ly);
    if (!r.ok) { out.innerHTML = String(errorView(r)); return; }
    out.innerHTML = String(html`<div class="muted" style="margin-bottom:10px">${r.data.length} cyno-able systems within ${ly.toFixed(2)} LY of ${n.jfrom}</div><div class="panel" style="padding:0"><div class="table-wrap" style="max-height:70vh"><table><tbody>
      ${r.data.map(s => html`<tr><td><b>${s.name}</b></td><td>${secBadge(s.security)}</td><td class="muted">${s.region}</td><td class="right num">${s.ly.toFixed(2)} LY</td></tr>`)}</tbody></table></div></div>`);
  };
}

function drawJumpPlan(d) {
  const out = $('#jp-out'); if (!out) return;
  const f = d.fuel;
  const wg = d.withoutGates;
  out.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Jumps', d.jumps + (d.gates ? ` + ${d.gates} gate${d.gates === 1 ? '' : 's'}` : ''), `${d.from} → ${d.to}`)}
      ${stat('Range', d.range.toFixed(2) + ' LY', `${d.ship}, Calibration ${ROMAN[d.jdc] || '0'}`)}
      ${f ? stat('Fuel', fmtNum(f.total), `${f.name}${f.cost ? ' · ' + fmtCompact(f.cost) + ' ISK at Jita' : ''} · ${fmtNum(Math.round(f.volume))} m³`) : stat('Total distance', d.totalLy.toFixed(2) + ' LY')}
      ${stat('Fatigue at arrival', fmtDuration(d.finalFatigueMin * 60000, true), `≈ ${fmtDuration(d.waitMin * 60000, true)} of jump timers on the way`, d.finalFatigueMin > 120 ? 'gold' : '')}</div>
    ${wg && !wg.error && (wg.jumps !== d.jumps || (wg.fuel && f && wg.fuel !== f.total)) ? html`<div class="notice" style="margin-bottom:12px">The gates save ${[wg.jumps > d.jumps ? `${wg.jumps - d.jumps} jump${wg.jumps - d.jumps === 1 ? '' : 's'}` : '', wg.fuel && f && wg.fuel > f.total ? `${fmtNum(wg.fuel - f.total)} isotopes${f.price ? ' (' + fmtCompact((wg.fuel - f.total) * f.price) + ' ISK)' : ''}` : ''].filter(Boolean).join(' and ') || 'nothing'} compared with jumping straight from ${d.from}.</div>` : ''}
    ${d.undockedStops ? html`<div class="notice" style="margin-bottom:12px">${d.undockedStops} stop${d.undockedStops === 1 ? ' has' : 's have'} no NPC station: you’ll wait out the jump timer in space or tethered at a citadel.</div>` : ''}
    <div class="panel" style="padding:0"><table><thead><tr><th>#</th><th>From</th><th>To</th><th>Sec</th><th>Region</th><th>Stop</th><th class="right">Distance</th><th class="right">Fuel</th><th class="right">Wait before next</th><th class="right">Fatigue after</th></tr></thead><tbody>
      ${d.legs.map((l, i) => html`<tr><td class="dim">${i + 1}</td><td>${l.from}</td><td><b>${l.to}</b>${l.kills >= 5 ? html` <span class="badge red" title="Ship and pod kills in the last hour">${l.kills} kills</span>` : ''}</td><td>${secBadge(l.security)}</td><td class="muted">${l.region}</td>
        <td style="white-space:nowrap">${l.kind === 'gate' ? html`<span class="badge">Gate</span>` : l.midpoint ? (l.stations ? html`<span class="badge green" title="NPC stations">Dock · ${l.stations}</span>` : html`<span class="badge gold">In space</span>`) : html`<span class="badge accent">Cyno</span>`}</td>
        <td class="right num">${l.kind === 'jump' ? l.ly.toFixed(2) + ' LY' : '—'}</td><td class="right num">${l.kind === 'jump' && f ? fmtNum(l.fuel) : '—'}</td>
        <td class="right num">${l.kind === 'jump' ? fmtDuration(l.reactivationMin * 60000, true) : ''}</td><td class="right num">${l.kind === 'jump' ? fmtDuration(l.fatigueMin * 60000, true) : ''}</td></tr>`)}</tbody></table></div>
    <div class="row" style="gap:8px;margin-top:10px;justify-content:flex-start;flex-wrap:wrap">
      <button class="btn btn-primary" id="jp-send">Send route to EVE</button>
      <button class="btn btn-ghost" id="jp-cyno-check">Who can light the cynos</button>
      <button class="btn btn-ghost" id="jp-cynos">Copy the cyno list</button>
      ${f ? html`<button class="btn btn-ghost" id="jp-fuel">Copy fuel to buy (round trip ${fmtNum(f.roundTrip)})</button>` : ''}</div>
    <div class="dim" style="font-size:12px;margin-top:8px">Fuel: ${f ? `${fmtNum(f.perLyBase)} per LY base, × ${f.mult.toFixed(2)} for Jump Fuel Conservation ${ROMAN[d.jfc] || '0'}${/Jump Freighter/i.test(d.group || '') ? ` and Jump Freighters ${ROMAN[d.jf] || '0'}` : ''}. ` : ''}Fatigue uses the standard formula with the 5-hour cap; jump freighters and Rorquals get the 90% distance reduction. Treat timers as estimates.${d.pilot ? ` Skills from your pilot${d.pilot.inHull ? `, who is in a ${d.pilot.inHull}` : ''}.` : ''}</div>`);
  $('#jp-send').onclick = async () => {
    const charId = await pickUiPilot('waypoint'); if (!charId) return;
    const r = await api.ui.waypoints(charId, d.waypoints);
    toast(r.ok ? `${d.waypoints.length} stops sent to ${r.data.pilot}. Gate to the first, then jump to each cyno system in turn.` : r.error, !r.ok);
  };
  $('#jp-cyno-check').onclick = () => openCynoCheck(d);
  $('#jp-cynos').onclick = () => {
    const jumps = d.legs.filter(l => l.kind === 'jump');
    navigator.clipboard.writeText(`${d.ship}: ${d.from} → ${d.to}\n` + jumps.map((l, i) => `Jump ${i + 1}: ${l.to} (${(Math.round(l.security * 10) / 10).toFixed(1)}, ${l.region})${l.midpoint ? (l.stations ? ' - dock' : ' - in space') : ' - destination'}`).join('\n'));
    toast(`Copied ${jumps.length} cyno system${jumps.length === 1 ? '' : 's'}`);
  };
  if ($('#jp-fuel')) $('#jp-fuel').onclick = () => { navigator.clipboard.writeText(`${f.name} ${f.roundTrip}`); toast(`Copied ${fmtNum(f.roundTrip)} ${f.name} for the Multibuy window`); };
}

async function tUniverse(stillCurrent) {
  setContent(loadingView('Loading universe status…'));
  const r = await api.nav.universe();
  if (stillCurrent && !stillCurrent()) return;
  if (!r.ok) return setContent(errorView(r));
  const d = r.data;
  const now = Date.now();
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">${stat('Sov campaigns', d.campaigns.length, d.campaigns.filter(c => Date.parse(c.start) < now).length + ' running now')}${stat('Incursions', d.incursions.length)}
      ${stat('Thera / Turnur holes', d.thera.length, d.theraError || 'From EVE-Scout')}${stat('Contested FW systems', d.fw.filter(f => f.contested !== 'uncontested').length)}</div>
    <div class="grid grid-2">
      <div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Thera & Turnur connections</h3></div><div class="table-wrap" style="max-height:420px">${d.thera.length ? html`<table><thead><tr><th>Hub</th><th>Connects to</th><th>Region</th><th>Sig</th><th>Size</th><th class="right">Left</th></tr></thead><tbody>
        ${d.thera.map(t => html`<tr><td>${t.hub}</td><td><b>${t.system}</b></td><td class="muted">${t.region}</td><td class="num">${t.sig}${t.hubSig ? html`<div class="dim">${t.hub}: ${t.hubSig}</div>` : ''}</td><td class="muted">${humanize(t.size)}</td><td class="right num">${t.hours !== null ? t.hours + 'h' : ''}</td></tr>`)}</tbody></table>` : html`<div class="muted" style="padding:14px 18px">${d.theraError || 'None listed'}</div>`}</div></div>
      <div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Sovereignty campaigns</h3></div><div class="table-wrap" style="max-height:420px">${d.campaigns.length ? html`<table><thead><tr><th>System</th><th>Structure</th><th>Defender</th><th>Starts</th><th class="right">Score D/A</th></tr></thead><tbody>
        ${d.campaigns.map(c => html`<tr><td><b>${c.system}</b><div class="dim">${c.region}</div></td><td>${c.type}</td><td class="muted">${c.defender}</td><td class="nowrap">${Date.parse(c.start) > now ? countdownCell(c.start) : raw('<span class="badge red">Live</span>')}<div class="dim">${eveTime(c.start)}</div></td>
          <td class="right num">${c.defenderScore !== undefined ? Math.round(c.defenderScore * 100) + ' / ' + Math.round(c.attackersScore * 100) : ''}</td></tr>`)}</tbody></table>` : html`<div class="muted" style="padding:14px 18px">None</div>`}</div></div>
      <div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Incursions</h3></div>${d.incursions.length ? html`<table><thead><tr><th>Staging</th><th>Region</th><th>State</th><th class="right">Systems</th><th class="right">Influence</th></tr></thead><tbody>
        ${d.incursions.map(i => html`<tr><td><b>${i.staging}</b></td><td class="muted">${i.region}</td><td><span class="badge ${i.state === 'mobilizing' ? 'gold' : i.state === 'withdrawing' ? '' : 'red'}">${humanize(i.state)}</span>${i.boss ? raw(' <span class="badge red">Boss</span>') : ''}</td>
          <td class="right num">${i.systems}</td><td class="right num">${Math.round(i.influence * 100)}%</td></tr>`)}</tbody></table>` : html`<div class="muted" style="padding:14px 18px">None</div>`}</div>
      <div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Faction warfare (most contested)</h3></div><div class="table-wrap" style="max-height:420px"><table><thead><tr><th>System</th><th>Occupier</th><th style="width:160px">Contested</th></tr></thead><tbody>
        ${d.fw.slice(0, 60).map(f => html`<tr><td><b>${f.system}</b><div class="dim">${f.region}</div></td><td class="muted">${f.occupier}${f.owner !== f.occupier ? html`<div class="dim">owned by ${f.owner}</div>` : ''}</td>
          <td><div class="bar ${f.pct > 0.75 ? 'gold' : ''}" style="margin:4px 0"><i style="width:${Math.min(100, f.pct * 100).toFixed(1)}%"></i></div><span class="dim">${Math.round(f.pct * 100)}%</span></td></tr>`)}</tbody></table></div></div>
    </div>`);
}


// ---------- Route safety ----------
const HAZ_ICON = { camp: '⛔', undock: '⛔', gank: '☠', activity: '⚠' };
async function routeSystemKills(p) {
  const r = await api.nav.routeCheck([{ id: p.id, kills: p.kills }], { hours: 1 });
  if (!r.ok) throw new Error(r.error);
  const x = (r.data.reports || [])[0];
  if (!x) return html`<div class="dim">Only NPC or isolated kills in ${p.name} in the last hour.</div>`;
  return html`${x.hazards.length ? html`<div style="margin-bottom:6px">${x.hazards.map(z => html`<span class="badge ${z.severity === 'danger' ? 'red' : z.severity === 'warn' ? 'gold' : ''}" title="${z.detail}">${HAZ_ICON[z.type] || '⚠'} ${z.title}</span> `)}</div>` : ''}
    ${x.pilots && x.pilots.length ? html`<div style="margin-bottom:6px">${x.pilots.map(q => html`<a href="#" data-pilot="${q.id}" class="badge ${q.tone}" style="text-decoration:none">${q.name}</a> `)}</div>` : ''}
    ${x.kills && x.kills.length ? html`<table><tbody>${x.kills.map(k => html`<tr><td class="dim nowrap">${Math.round((Date.now() - Date.parse(k.time)) / 60000)}m ago</td><td>${icon(k.victimShip, 16)}${k.victimShipName || ''}${k.concord ? raw(' <span class="badge">CONCORD</span>') : ''}</td><td class="muted">${k.where || ''}</td><td class="right num">${k.attackers} attackers</td><td class="right num">${k.value ? fmtCompact(k.value) : ''}</td><td><a href="#" data-link="https://zkillboard.com/kill/${k.id}/">zKill ↗</a></td></tr>`)}</tbody></table>` : html`<div class="dim">No killmails found yet. zKillboard can lag a few minutes behind.</div>`}`;
}

async function runRouteCheck(d, hours) {
  const box = $('#rt-safety'); if (!box) return;
  const hot = d.path.filter(p => p.kills > 0).length;
  box.innerHTML = String(html`<div class="panel">${loadingView(hours > 1 ? `Checking ${Math.min(40, d.path.length)} systems on zKillboard (about ${Math.ceil(Math.min(40, d.path.length) * 1.3)} seconds)…` : hot ? `Checking ${hot} system${hot === 1 ? '' : 's'} with recent kills…` : 'No kills on this route in the last hour.')}</div>`);
  if (hours === 1 && !hot) { drawRouteSafety(d, { verdict: 'clear', reports: [], checked: 0, hours: 1 }); return; }
  const r = await api.nav.routeCheck(d.path.map(p => ({ id: p.id, kills: p.kills })), { hours });
  if (!r.ok) { box.innerHTML = String(errorView(r)); return; }
  drawRouteSafety(d, r.data);
}

function drawRouteSafety(d, s) {
  const box = $('#rt-safety'); if (!box) return;
  const bad = s.reports.filter(r => r.hazards.some(z => z.severity !== 'info'));
  const tone = s.verdict === 'danger' ? 'red' : s.verdict === 'warn' ? 'gold' : 'green';
  const headline = s.verdict === 'danger' ? 'Active danger on this route' : s.verdict === 'warn' ? 'Recent trouble on this route' : 'No gate camps or ganking seen';
  box.innerHTML = String(html`<div class="panel" style="border-color:var(--${raw(tone === 'green' ? 'line' : tone)})">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">Route safety · <span style="color:var(--${raw(tone)})">${headline}</span></h3>
      <div style="display:flex;gap:6px">${bad.length ? html`<button class="btn btn-primary" id="rt-avoid-bad">Avoid ${bad.length} system${bad.length === 1 ? '' : 's'} and re-route</button>` : ''}<button class="btn btn-ghost" id="rt-recheck">⟳ Re-check</button></div></div>
    <div class="dim" style="font-size:12px;margin:4px 0 10px">${s.hours === 1 ? `Checked the ${s.checked} system${s.checked === 1 ? '' : 's'} with kills in the last hour` : `Checked ${s.checked} systems over the last ${s.hours} hours`} using zKillboard. Camps can start after you check, so re-check before you undock.</div>
    ${s.reports.length ? s.reports.map(r => html`<div style="border-top:1px solid var(--line);padding:10px 0">
      <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b><a href="#" data-system="${r.system}" style="color:inherit">${r.system}</a></b> ${r.security !== null && r.security !== undefined ? secBadge(r.security) : ''} <span class="dim">jump ${r.index}</span>
        ${r.groups && r.groups.length ? html`<span class="muted" style="font-size:12px">by ${r.groups.map(g => `${g.name} (${g.kills})`).join(', ')}</span>` : ''}</div>
      ${r.error ? html`<div class="dim">${r.error}</div>` : ''}
      ${r.hazards.map(z => html`<div style="margin-top:6px"><span class="badge ${z.severity === 'danger' ? 'red' : z.severity === 'warn' ? 'gold' : ''}">${HAZ_ICON[z.type] || '⚠'} ${z.title}</span>${z.onRoute ? raw(' <span class="badge red">on your route</span>') : ''}
        <div class="muted" style="font-size:12.5px;margin-top:3px">${z.detail}</div></div>`)}
      ${r.ships && r.ships.length ? html`<div style="margin-top:6px;font-size:12px" class="muted">Ships: ${r.ships.map(x => html`${icon(x.typeId, 16)}${x.name || x.typeId} ×${x.kills} `)}</div>` : ''}
      ${r.pilots && r.pilots.length ? html`<div style="margin-top:6px">${r.pilots.map(p => html`<a href="#" data-pilot="${p.id}" class="badge ${p.tone}" style="text-decoration:none" title="${p.flags.map(f => f.label).join(', ')}">${p.name}: ${p.level}</a> `)}</div>` : ''}
      ${r.kills && r.kills.length ? html`<details style="margin-top:6px"><summary class="dim" style="cursor:pointer;font-size:12px">${r.kills.length} recent kill${r.kills.length === 1 ? '' : 's'}</summary><table style="margin-top:6px"><tbody>${r.kills.map(k => html`<tr><td class="dim nowrap">${Math.round((Date.now() - Date.parse(k.time)) / 60000)}m ago</td><td>${icon(k.victimShip, 16)}${k.victimShipName || ''}${k.concord ? raw(' <span class="badge">CONCORD</span>') : ''}</td><td class="muted">${k.where}</td><td class="right num">${k.attackers}</td><td class="right num">${k.value ? fmtCompact(k.value) : ''}</td><td><a href="#" data-link="https://zkillboard.com/kill/${k.id}/">zKill ↗</a></td></tr>`)}</tbody></table></details>` : ''}
    </div>`) : html`<div class="muted">${s.checked ? 'Kills found were NPC or isolated, with no camps or ganks.' : 'Nobody has died on this route in the last hour.'}</div>`}
  </div>`);
  const hz = new Map();
  for (const r of s.reports) { const z = r.hazards.find(x => x.severity === 'danger') || r.hazards.find(x => x.severity === 'warn'); if (z) hz.set(r.systemId, { severity: z.severity, title: z.type === 'gank' ? 'gank' : z.type === 'activity' ? 'pvp' : 'camp' }); }
  api.overlay.setRoute({ path: d.path.map(p => ({ ...p, hazard: hz.get(p.id) || null })), from: d.from.name, to: d.to.name });
  for (const r of s.reports) {
    const row = document.querySelector(`[data-rt-row="${r.systemId}"] .rt-flag`); if (!row) continue;
    const z = r.hazards.find(x => x.severity === 'danger') || r.hazards.find(x => x.severity === 'warn');
    if (z) row.innerHTML = String(html`<span class="badge ${z.severity === 'danger' ? 'red' : 'gold'}">${HAZ_ICON[z.type] || '⚠'} ${z.type === 'gank' ? 'gank' : z.type === 'activity' ? 'pvp' : 'camp'}</span>`);
  }
  $('#rt-recheck').onclick = () => runRouteCheck(d, s.hours);
  const av = $('#rt-avoid-bad');
  if (av) av.onclick = () => {
    const n = navState;
    const skip = new Set([d.from.name, d.to.name]);
    const add = bad.map(r => r.system).filter(x => !skip.has(x));
    if (!add.length) return toast('The hot systems are your start or destination, so they can’t be avoided.', true);
    n.avoid = [...new Set([...n.avoid.split(/[\n,]/).map(x => x.trim()).filter(Boolean), ...add])].join('\n');
    $('#rt-avoid').value = n.avoid;
    $('#rt-go').click();
  };
}


// ---------- Courier contracts ----------
const courierState = { from: '', regions: [], maxPickup: 10, maxVolume: '', maxCollateral: '', minReward: '', secure: true, result: null, checks: {} };
async function tCourier() {
  const c = courierState;
  const rg = await api.couriers.regions();
  const regs = rg.ok ? rg.data : [];
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Courier contracts</h3>
      ${field('Start from', html`<div style="display:flex;gap:6px"><input type="text" id="cc-from" value="${c.from}" placeholder="e.g. Jita"><button class="btn btn-ghost" id="cc-me" title="Use a pilot's location">⌖</button></div>`)}
      ${field('Regions (up to 4)', html`<select id="cc-reg" multiple size="6" style="width:100%">${regs.map(r => html`<option value="${r.id}" ${raw(c.regions.includes(r.id) ? 'selected' : '')}>${r.name}</option>`)}</select>`, 'Leave empty for the start system’s region. Ctrl+click to pick several.')}
      <div class="grid grid-2">${field('Max jumps to pickup', html`<input type="number" id="cc-pick" value="${c.maxPickup}" min="0" max="60">`)}${field('Max volume m³', html`<input type="number" id="cc-vol" value="${c.maxVolume}" placeholder="e.g. 60000">`)}
        ${field('Max collateral ISK', html`<input type="number" id="cc-col" value="${c.maxCollateral}" placeholder="any">`)}${field('Min reward ISK', html`<input type="number" id="cc-rew" value="${c.minReward}" placeholder="any">`)}</div>
      ${checkbox('cc-secure', 'Highsec routes only', c.secure)}
      <button class="btn btn-primary" id="cc-go" style="width:100%">Find contracts</button>
      <div class="dim" style="font-size:12px;margin-top:8px">ISK per jump counts the jumps to the pickup plus the delivery route. Check a route before accepting. Busy highsec trade routes are where freighters get ganked.</div></div>
    <div id="cc-out">${c.result ? '' : emptyBox('Find public courier contracts near you, ranked by ISK per jump, with a gank and camp check on each route.')}</div></div>`);
  if (c.result) drawCouriers();
  $('#cc-me').onclick = () => fillFromPilots('#cc-from');
  $('#cc-go').onclick = async () => {
    Object.assign(c, { from: $('#cc-from').value.trim(), regions: [...$('#cc-reg').selectedOptions].map(o => Number(o.value)).slice(0, 4), maxPickup: Number($('#cc-pick').value) || 10,
      maxVolume: $('#cc-vol').value, maxCollateral: $('#cc-col').value, minReward: $('#cc-rew').value, secure: document.querySelector('[name="cc-secure"]').checked, checks: {} });
    if (!c.from) return toast('Enter a start system.', true);
    $('#cc-out').innerHTML = String(loadingView('Loading public contracts (can take a little while for busy regions)…'));
    const r = await api.couriers.find({ from: c.from, regionIds: c.regions, maxPickup: c.maxPickup, maxVolume: c.maxVolume, maxCollateral: c.maxCollateral, minReward: c.minReward, secure: c.secure });
    if (!r.ok) { $('#cc-out').innerHTML = String(errorView(r)); return; }
    c.result = r.data; drawCouriers();
  };
}

function drawCouriers() {
  const c = courierState, d = c.result, box = $('#cc-out'); if (!box || !d) return;
  const chk = id => c.checks[id];
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:14px">${stat('Contracts', d.shown, `of ${d.total} public couriers in ${d.regions.join(', ')}`)}${stat('Best ISK/jump', d.rows[0] ? fmtCompact(d.rows[0].iskPerJump) : '—')}
      ${stat('Highsec only', d.rows.filter(r => !r.leavesHs).length)}${stat('Unknown locations', d.unknownLoc, d.unknownLoc ? 'Private structures your pilots can’t see' : '')}</div>
    ${d.rows.length ? html`<div class="panel" style="padding:0"><div class="table-wrap" style="max-height:72vh"><table><thead><tr><th>Pickup</th><th>Deliver to</th><th class="right">Jumps</th><th class="right">Reward<div class="dim" style="font-weight:400">ISK/jump</div></th><th class="right">Collateral<div class="dim" style="font-weight:400">m³</div></th><th>Route safety</th></tr></thead><tbody>
      ${d.rows.map(r => xRow('cc' + r.id, html`
        <td><b>${r.from.system}</b> ${secBadge(r.from.security)}<div class="dim" style="max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px" title="${r.from.name}">${r.pickupJumps}j away · ${r.from.name}</div></td>
        <td><b>${r.to.system}</b> ${secBadge(r.to.security)}<div class="dim" style="max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px" title="${r.to.name}">${r.to.name}</div>${r.warn.map(w => html`<div class="gold" style="font-size:11px;max-width:170px">⚠ ${w}</div>`)}</td>
        <td class="right num">${r.jumps}${r.lowsecJumps ? html`<div class="neg" style="font-size:11px">${r.lowsecJumps} low/null</div>` : ''}</td>
        <td class="right num">${fmtCompact(r.reward)}<div><b>${fmtCompact(r.iskPerJump)}</b></div></td><td class="right num">${fmtCompact(r.collateral)}<div class="dim">${fmtNum(Math.round(r.volume))}</div></td>
        <td style="min-width:130px"><div id="cc-chk-${r.id}">${chk(r.id) ? courierCheckBadge(chk(r.id)) : html`<button class="btn btn-ghost" style="padding:2px 8px;font-size:12px" data-cc-check="${r.id}">Check route</button>`}</div>
          <div style="margin-top:4px;font-size:11.5px"><a href="#" data-cc-open="${r.id}" title="Needs in-game control">Open in game</a>${r.issuerId ? html` · <a href="#" data-pilot="${r.issuerId}" class="dim" title="Check the issuer before accepting">${r.issuer || 'issuer'}</a>` : ''}</div></td>`, '', 6, { title: 'Click to see the route system by system', load: () => courierRoute(r) }))}</tbody></table></div></div>
      <div class="toolbar" style="margin-top:10px"><button class="btn btn-ghost" id="cc-check-top">Check the top 5 routes</button></div>` : emptyBox('No courier contracts match these filters.')}`);
  xOpenLazy(box);
  const check = async id => {
    const r = d.rows.find(x => x.id === Number(id)); const cell = $('#cc-chk-' + id); if (!r || !cell) return;
    cell.innerHTML = String(raw('<span class="dim">checking…</span>'));
    const res = await api.nav.routeCheck(r.path.map(pid => ({ id: pid })), { hours: 1, fetchKills: true, grade: false });
    c.checks[id] = res.ok ? res.data : { error: res.error };
    cell.innerHTML = String(courierCheckBadge(c.checks[id]));
  };
  box.querySelectorAll('[data-cc-check]').forEach(b => b.onclick = () => check(b.dataset.ccCheck));
  box.querySelectorAll('[data-cc-open]').forEach(b => b.onclick = e => { e.preventDefault(); openInGame('contract', b.dataset.ccOpen); });
  const top = $('#cc-check-top'); if (top) top.onclick = async () => { for (const r of d.rows.slice(0, 5)) if (!c.checks[r.id]) await check(r.id); };
}

async function courierRoute(r) {
  const res = await api.nav.route(r.from.system, r.to.system, { pref: 'shortest', wormholes: false, thera: false });
  if (!res.ok) throw new Error(res.error);
  const chk = courierState.checks[r.id];
  const hz = new Map(); if (chk && chk.reports) for (const x of chk.reports) hz.set(x.systemId, x.hazards.filter(z => z.severity !== 'info'));
  const path = res.data.path;
  return html`<div class="dim" style="font-size:12px;margin-bottom:6px">${path.length - 1} jumps from ${r.from.system} to ${r.to.system}${chk ? '' : '. Press "Check route" to flag camps and ganks on it.'}</div>
    <div style="display:flex;flex-wrap:wrap;gap:4px 6px;font-size:12.5px;line-height:1.9">${path.map((p, i) => { const h = hz.get(p.id) || [];
      return html`<span style="white-space:nowrap">${i ? raw('<span class="dim">›</span> ') : ''}<a href="#" data-system="${p.id}" style="color:${raw(SEC_COLOR(p.security))}">${p.name}</a>${p.kills ? html`<sup class="neg" style="font-size:10px"> ${p.kills}</sup>` : ''}${h.map(z => html` <span class="badge ${z.severity === 'danger' ? 'red' : 'gold'}" title="${z.detail}">${HAZ_ICON[z.type] || '⚠'} ${z.title}</span>`)}</span>`; })}</div>
    <div class="dim" style="font-size:11.5px;margin-top:4px">Shortest gate route. Small red numbers are ship kills in the last hour.</div>`;
}

function courierCheckBadge(x) {
  if (x.error) return html`<span class="dim" title="${x.error}">failed</span>`;
  const hz = x.reports.flatMap(r => r.hazards.filter(z => z.severity !== 'info').map(z => `${r.system}: ${z.title}`));
  return x.verdict === 'clear' ? raw('<span class="badge green">Clear (1h)</span>')
    : html`<span class="badge ${x.verdict === 'danger' ? 'red' : 'gold'}" title="${hz.join('\n')}">${x.verdict === 'danger' ? '☠ Danger' : '⚠ Trouble'}</span><div class="dim" style="font-size:11px">${hz[0] || ''}</div>`;
}


// ---------- Jump bridges ----------
async function manageBridges() {
  const cur = await api.bridges.list();
  const list = cur.ok ? cur.data : [];
  openModal('Alliance jump bridges', html`
    <div class="muted" style="margin-bottom:8px">Paste your alliance's Ansiblex list, one bridge per line. These formats all work:</div>
    <pre class="mono-area" style="margin:0 0 10px;padding:8px;background:var(--bg-2);border-radius:6px;font-size:12px">1DQ1-A » 8QT-H4 - Imperium Bridge
Y-2ANO &lt;-&gt; PR-8CN
K-6K16    1DQ1-A</pre>
    ${field('Bridges', textarea('jb', list.map(b => `${b.aName} » ${b.bName}`).join('\n'), 10))}
    <div class="dim" style="font-size:12px">Saved on this PC. ${list.length} bridge${list.length === 1 ? '' : 's'} saved now. Autopilot can't take bridges, so "Send route to EVE" stops before the first one.</div>`, {
    submit: 'Save bridges',
    onSubmit: async d => {
      const r = await api.bridges.parse(d.jb);
      if (!r.ok) throw new Error(r.error);
      const s = await api.bridges.save(r.data.bridges, 'replace');
      if (!s.ok) throw new Error(s.error);
      toast(`${s.data.length} jump bridge${s.data.length === 1 ? '' : 's'} saved${r.data.skipped.length ? `. Skipped ${r.data.skipped.length} line${r.data.skipped.length === 1 ? '' : 's'} without two system names, e.g. "${r.data.skipped[0]}"` : ''}`, r.data.skipped.length > 0);
      if (state.toolsTab === 't-route') tRoute();
    }
  });
}


// ---------- Hunting grounds & safe ratting ----------
const huntState = { from: '', jumps: 6, mode: 'hunt', zones: ['ls', 'ns'], bridges: false, result: null, deep: {} };
function tHunt() {
  const h = huntState;
  if (h.mode === 'camps' && !h.campsInit) { h.campsInit = true; h.zones = ['hs', 'ls', 'ns']; h.jumps = Math.max(h.jumps || 0, 8); }
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Hunting &amp; ratting</h3>
      <div class="seg" style="margin-bottom:12px">${[['hunt', 'Hunting grounds'], ['rat', 'Safe ratting'], ['camps', 'Gate camps']].map(([k, l]) => html`<button data-hm="${k}" class="${h.mode === k ? 'active' : ''}">${l}</button>`)}</div>
      ${field('Near', html`<div style="display:flex;gap:6px"><input type="text" id="hn-from" value="${h.from}" placeholder="e.g. Tama"><button class="btn btn-ghost" id="hn-me" title="Use a pilot's location">⌖</button></div>`)}
      ${field('Within jumps', html`<input type="number" id="hn-j" value="${h.jumps}" min="1" max="15">`)}
      ${field('Space', html`<div class="pi-chips">${[['hs', 'Highsec'], ['ls', 'Lowsec'], ['ns', 'Nullsec']].map(([k, l]) => html`<label class="check" style="margin:0 12px 0 0"><input type="checkbox" data-hz="${k}" ${raw(h.zones.includes(k) ? 'checked' : '')}> ${l}</label>`)}</div>`)}
      ${checkbox('hn-jb', 'Use our jump bridges', h.bridges)}
      <button class="btn btn-primary" id="hn-go" style="width:100%">Search</button>
      <div class="dim" style="font-size:12px;margin-top:8px">${h.mode === 'camps' ? html`Lists gate and undock camps active right now, for when you want a fight. Checks the busiest systems in range on zKillboard, so it takes a few seconds. Jump clones near trade hubs make good launch points.` : h.mode === 'hunt' ? 'Ranks systems where NPCs are dying (ratters at work) but players aren’t, closer first. Dead ends and quiet systems rank higher.' : 'Ranks quiet systems with no player kills in the last hour and little traffic. Dead ends rank higher because hostiles can only come one way.'} Based on CCP’s hourly stats. Use <b>Check 3h</b> for a zKillboard look at the last 3 hours.</div></div>
    <div id="hn-out">${h.result ? '' : emptyBox(h.mode === 'camps' ? 'Find gate camps to fight near you or a trade hub.' : h.mode === 'hunt' ? 'Find active ratters nearby.' : 'Find quiet systems to rat in.')}</div></div>`);

  if (h.result && h.result.mode === h.mode) drawHunt();
  document.querySelectorAll('[data-hm]').forEach(b => b.onclick = () => { h.mode = b.dataset.hm; h.result = null; tHunt(); });
  $('#hn-me').onclick = () => fillFromPilots('#hn-from');
  $('#hn-go').onclick = async () => {
    Object.assign(h, { from: $('#hn-from').value.trim(), jumps: Number($('#hn-j').value) || 6, zones: [...document.querySelectorAll('[data-hz]:checked')].map(x => x.dataset.hz), bridges: document.querySelector('[name="hn-jb"]').checked, deep: {} });
    if (!h.from) return toast('Enter a system.', true);
    if (h.mode === 'camps') {
      $('#hn-out').innerHTML = String(loadingView('Checking the busiest systems on zKillboard…'));
      const c = await api.camps({ from: h.from, jumps: h.jumps, zones: h.zones, bridges: h.bridges });
      if (!c.ok) { $('#hn-out').innerHTML = String(errorView(c)); return; }
      h.result = { ...c.data, mode: 'camps' }; drawHunt(); return;
    }
    $('#hn-out').innerHTML = String(loadingView('Reading CCP’s hourly stats…'));
    const r = await api.hunt.find({ from: h.from, jumps: h.jumps, mode: h.mode, zones: h.zones, bridges: h.bridges });
    if (!r.ok) { $('#hn-out').innerHTML = String(errorView(r)); return; }
    h.result = r.data; drawHunt();
  };
}

function drawCamps(d, box) {
  box.innerHTML = String(html`<div class="muted" style="margin-bottom:10px">${d.rows.length} camp${d.rows.length === 1 ? '' : 's'} found · checked the ${d.checked} busiest of ${d.candidates} systems with kills in the last hour, within ${d.jumps} jumps of ${d.from}</div>
    ${d.rows.length ? html`<div class="panel" style="padding:0"><table><thead><tr><th>Where</th><th class="right">Jumps</th><th class="right">Kills</th><th class="right">Latest</th><th>Campers</th><th></th></tr></thead><tbody>
    ${d.rows.map((r, i) => xRow('camp' + i, html`<td><b><a href="#" data-system="${r.id}" style="color:inherit">${r.name}</a></b> ${secBadge(r.security)} <span class="muted">${r.where}</span>
        ${r.smartbomb ? raw(' <span class="badge red">smartbombs</span>') : ''}${r.bubbles ? raw(' <span class="badge gold">bubbles</span>') : ''}<div class="dim" style="font-size:11.5px">${r.region}</div></td>
      <td class="right num">${r.jumps}</td><td class="right num">${r.kills}</td><td class="right num ${r.latest <= 20 ? 'neg' : ''}">${r.latest} min ago</td>
      <td style="font-size:12px">${r.groups.slice(0, 2).map(g => g.name).join(', ')}<div class="dim">${r.ships.slice(0, 3).map(s => s.name).join(', ')}</div></td>
      <td class="nowrap" style="font-size:12px"><a href="#" data-hn-route="${r.name}">Route</a></td>`,
      html`<div class="grid grid-2" style="gap:14px"><div><b style="font-size:12px">Ships they fly</b>${r.ships.map(s => html`<div class="skill-row" style="font-size:12.5px"><span>${icon(s.typeId, 16)}${s.name}</span><span class="num">${s.kills} kill${s.kills === 1 ? '' : 's'}</span></div>`)}</div>
        <div><b style="font-size:12px">Recent kills</b>${r.recent.map(k => html`<div class="skill-row" style="font-size:12.5px"><span>${icon(k.victimShip, 16)}${k.victimShipName} <span class="dim">${k.where}</span></span><span class="num dim">${fmtCompact(k.value)} · ${k.attackers} attackers</span></div>`)}
        ${r.pilots.length ? html`<div style="margin-top:6px;font-size:12px">Check the campers: ${r.pilots.map(p => html`<a href="#" data-pilot="${p.id}">${p.name}</a> `)}</div>` : ''}</div></div>`, 6))}</tbody></table></div>`
    : emptyBox('No gate camps found in range right now. Try more jumps or check again in a few minutes.')}`);
  box.querySelectorAll('[data-hn-route]').forEach(a => a.onclick = e => { e.preventDefault(); openRouteCard(huntState.from, a.dataset.hnRoute); });
}

function drawHunt() {
  const h = huntState, d = h.result, box = $('#hn-out'); if (!box || !d) return;
  if (d.mode === 'camps') return drawCamps(d, box);
  box.innerHTML = String(html`<div class="muted" style="margin-bottom:10px">${d.rows.length} of ${d.checked} systems within ${d.jumps} jumps of ${d.from} · CCP stats from ${new Date(d.updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
    ${d.rows.length ? html`<div class="panel" style="padding:0"><div class="table-wrap" style="max-height:74vh"><table><thead><tr><th>System</th><th class="right">Jumps</th><th class="right">NPC kills</th><th class="right">Ships / pods</th><th class="right">Traffic</th><th>Sov</th><th style="width:22%">Why</th><th></th></tr></thead><tbody>
      ${d.rows.slice(0, 40).map(r => html`<tr><td><b><a href="#" data-system="${r.id}" style="color:inherit">${r.name}</a></b> ${secBadge(r.security)}${r.gates === 1 ? raw(' <span class="badge">dead end</span>') : ''}<div class="dim" style="font-size:11.5px">${r.region}</div>
          <div class="bar" style="margin-top:4px;max-width:120px"><i style="width:${r.pct}%"></i></div></td>
        <td class="right num">${r.jumps}</td><td class="right num ${r.npc ? 'pos' : 'dim'}">${r.npc}</td><td class="right num ${r.ship + r.pod ? 'neg' : 'dim'}">${r.ship} / ${r.pod}</td><td class="right num">${r.traffic}</td>
        <td class="muted" style="font-size:12px">${r.sovName || ''}</td><td class="muted" style="font-size:11.5px">${r.why.join(' · ')}</td>
        <td class="nowrap" style="font-size:12px"><span id="hn-deep-${r.id}">${h.deep[r.id] ? deepBadge(h.deep[r.id]) : html`<a href="#" data-hn-deep="${r.id}">Check 3h</a>`}</span><br><a href="#" data-hn-route="${r.name}">Route</a> · <a href="#" data-hn-map="${r.id}">Map</a></td></tr>`)}</tbody></table></div></div>`
    : emptyBox(h.mode === 'hunt' ? 'No ratting activity found in range in the last hour.' : 'No quiet systems in range. Try more jumps or another area.')}`);
  box.querySelectorAll('[data-hn-deep]').forEach(a => a.onclick = async e => {
    e.preventDefault(); const id = a.dataset.hnDeep; const cell = $('#hn-deep-' + id); cell.textContent = 'checking…';
    const r = await api.hunt.deep(Number(id), 3); h.deep[id] = r.ok ? r.data : { error: r.error }; cell.innerHTML = String(deepBadge(h.deep[id]));
  });
  box.querySelectorAll('[data-hn-route]').forEach(a => a.onclick = e => { e.preventDefault(); openRouteCard(h.from, a.dataset.hnRoute); });
  box.querySelectorAll('[data-hn-map]').forEach(a => a.onclick = e => { e.preventDefault(); const r = d.rows.find(x => x.id === Number(a.dataset.hnMap)); mapState.regionId = r.regionId; mapState.sel = r.id; mapState.view = null; go('liveMap'); });
}
const deepBadge = x => x.error ? html`<span class="dim" title="${x.error}">failed</span>` : x.kills ? html`<span class="badge red" title="${fmtCompact(x.value)} ISK destroyed">${x.kills} kill${x.kills > 1 ? 's' : ''} / 3h</span>` : raw('<span class="badge green">quiet 3h</span>');
