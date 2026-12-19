'use strict';
/* Hauling Loop, JF Courier, Blue Loot, PI Templates, Corp Finder and the Combat Simulator, plus the cyno check
 * (from the Jump Planner) and the skyhook raid plan (from Raidable Skyhooks). */

const selOpts = (id, v, opts, style = '') => html`<select id="${id}" ${raw(style ? `style="${style}"` : '')}>${opts.map(([k, l]) => html`<option value="${k}" ${raw(String(k) === String(v) ? 'selected' : '')}>${l}</option>`)}</select>`;
const numBox = (id, v, extra = '', w = '100%') => html`<input type="number" id="${id}" value="${v}" ${raw(extra)} style="width:${w}">`;

// ---------- Hauling loop ----------
const loopState = { hubs: ['Jita', 'Amarr', 'Dodixie'], items: '', cargo: 60000, capital: 2000000000, tax: 3.375, broker: 1.5, sell: 'instant', pref: 'safer', out: null };

function tLoop() {
  const s = loopState;
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Hauling loop</h3>
      <div class="dim" style="font-size:12px;margin-bottom:6px">Hubs in order. The loop comes back to the first.</div>
      ${[0, 1, 2, 3].map(i => field(`Stop ${i + 1}`, selOpts('lp-h' + i, s.hubs[i] || '', [['', i < 2 ? 'Pick a hub' : 'None'], ...HUB_LIST.map(h => [h, h])])))}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Cargo m³', numBox('lp-cargo', s.cargo, 'min="100" step="1000"'))}${field('ISK to spend', numBox('lp-cap', s.capital, 'min="1000000" step="100000000"'))}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Sales tax %', numBox('lp-tax', s.tax, 'step="0.01"'))}${field('Broker fee %', numBox('lp-broker', s.broker, 'step="0.01"'))}</div>
      ${field('Sell by', selOpts('lp-sell', s.sell, [['instant', 'Straight to buy orders'], ['order', 'Listing sell orders']]))}
      ${field('Route', selOpts('lp-pref', s.pref, [['safer', 'Safer (high-sec)'], ['shortest', 'Shortest'], ['hsonly', 'High-sec only']]))}
      ${field('Items to consider', html`<textarea id="lp-items" rows="4" class="mono-area" style="width:100%" placeholder="One per line. Empty: a list of common trade goods">${s.items}</textarea>`)}
      <button class="btn btn-primary" id="lp-go" style="width:100%">Plan the loop</button></div>
    <div id="lp-out">${emptyBox('Buy at one hub, sell at the next, and round the loop: the best cargo for each leg within your hold and wallet, with the profit per trip and per jump.')}</div></div>`);
  if (s.out) drawLoop();
  $('#lp-go').onclick = async () => {
    Object.assign(s, { hubs: [0, 1, 2, 3].map(i => $('#lp-h' + i).value).filter(Boolean), cargo: Number($('#lp-cargo').value), capital: Number($('#lp-cap').value), tax: Number($('#lp-tax').value),
      broker: Number($('#lp-broker').value), sell: $('#lp-sell').value, pref: $('#lp-pref').value, items: $('#lp-items').value });
    $('#lp-out').innerHTML = String(loadingView('Checking ' + s.hubs.join(', ') + '…'));
    const r = await api.haul.loop({ hubs: s.hubs, items: s.items.split(/\n/).map(x => x.trim()).filter(Boolean), cargo: s.cargo, capital: s.capital, salesTax: s.tax, brokerFee: s.broker, sell: s.sell, pref: s.pref });
    if (!r.ok) { $('#lp-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawLoop();
  };
}
function drawLoop() {
  const d = loopState.out, box = $('#lp-out'); if (!box) return;
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Profit per loop', fmtCompact(d.profit) + ' ISK', d.sell === 'instant' ? 'selling to buy orders' : 'listing sell orders', d.profit > 0 ? 'pos' : '')}
      ${stat('Jumps', d.jumps, d.hubs.concat(d.hubs[0]).join(' → '))}
      ${stat('Per jump', d.perJump ? fmtCompact(d.perJump) + ' ISK' : '—')}
      ${stat('Hold', fmtNum(d.cargo) + ' m³', fmtCompact(d.capital) + ' ISK to spend')}</div>
    ${d.leavesHighsec ? html`<div class="notice" style="margin-bottom:12px">Part of this loop leaves high-sec. Pick High-sec only to stay safe.</div>` : ''}
    ${d.legs.map((l, i) => html`<div class="panel" style="margin-bottom:12px"><div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0;flex:1">${i + 1} · ${l.from} → ${l.to}</h3>
        <span class="dim">${l.jumps ?? '?'} jumps${l.lowsec ? ` · ${l.lowsec} outside high-sec` : ''}${l.hot.length ? ` · busy: ${l.hot.join(', ')}` : ''}</span><span class="num pos">${fmtCompact(l.profit)} ISK</span></div>
      ${l.items.length ? html`<table style="margin-top:8px"><thead><tr><th>Buy in ${l.from}</th><th class="right">Qty</th><th class="right">Each</th><th class="right">Sell in ${l.to}</th><th class="right">m³</th><th class="right">Spend</th><th class="right">Profit</th></tr></thead><tbody>
        ${l.items.map(it => html`<tr><td>${icon(it.typeId)}${it.name}</td><td class="right num">${fmtNum(it.qty)}</td><td class="right num">${fmtCompact(it.cost)}</td><td class="right num">${fmtCompact(it.sale)}</td><td class="right num">${fmtNum(Math.round(it.m3))}</td><td class="right num">${fmtCompact(it.spend)}</td><td class="right num pos">${fmtCompact(it.gain)}</td></tr>`)}</tbody></table>
        <div class="dim" style="font-size:12px;margin-top:6px">${fmtNum(Math.round(l.m3))} m³ · ${fmtCompact(l.spend)} ISK in cargo${l.alternatives.length ? ` · next best: ${l.alternatives.map(a => a.name).join(', ')}` : ''}</div>`
        : html`<div class="dim" style="margin-top:8px">Nothing worth carrying on this leg. Fly it empty, or add items to consider.</div>`}</div>`)}
    <div class="dim" style="font-size:12px">Prices are the best sell order where you buy and the best ${d.sell === 'instant' ? 'buy order' : 'sell order'} where you sell, checked against how much each market can take. Prices move: check before you buy.</div>`);
}

// ---------- JF courier ----------
const jfcState = { from: 'Jita', to: '', m3: 300000, collateral: 3000000000, perJump: 5000000, risk: 1, margin: 10, back: true, near: 3, hull: null, pilot: '', out: null, list: null };

async function tJfCourier() {
  const s = jfcState;
  const hullsR = await api.nav.jumpHulls(); const hulls = (hullsR.ok ? hullsR.data : []).filter(h => h.jf);
  if (hulls.length && !hulls.some(h => h.id === s.hull)) s.hull = hulls[0].id;
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Jump freighter courier</h3>
      ${field('Pickup system', html`<input type="text" id="jc-from" value="${s.from}">`)}${field('Drop-off system', html`<input type="text" id="jc-to" value="${s.to}">`)}
      ${field('Pilot', html`<select id="jc-pilot"><option value="">Skills at IV</option>${state.characters.filter(c => !c.needsReauth).map(c => html`<option value="${c.id}" ${raw(String(c.id) === String(s.pilot) ? 'selected' : '')}>${c.name}</option>`)}</select>`)}
      ${hulls.length ? field('Jump freighter', selOpts('jc-hull', s.hull, hulls.map(h => [h.id, `${h.name} · ${h.fuel}`]))) : ''}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Volume m³', numBox('jc-m3', s.m3, 'min="0" step="10000"'))}${field('Collateral ISK', numBox('jc-col', s.collateral, 'min="0" step="100000000"'))}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">${field('ISK per jump', numBox('jc-pj', s.perJump, 'min="0" step="1000000"'))}${field('Risk % of coll.', numBox('jc-risk', s.risk, 'min="0" step="0.1"'))}${field('Margin %', numBox('jc-margin', s.margin, 'min="0"'))}</div>
      <label class="check"><input type="checkbox" id="jc-back" ${raw(s.back ? 'checked' : '')}> Charge for the fuel to fly back empty</label>
      <button class="btn btn-primary" id="jc-go" style="width:100%">Price it</button>
      ${field('Contracts within this many gates of each end', selOpts('jc-near', s.near, [[0, 'Same system'], [2, '2 gates'], [3, '3 gates'], [5, '5 gates'], [8, '8 gates']]), '', )}
      <button class="btn btn-ghost" id="jc-find" style="width:100%">Find courier contracts for this route</button></div>
    <div id="jc-out">${emptyBox('What to charge for a jump freighter contract: fuel there (and back), your time per jump and a share of the collateral for the risk. Then find public courier contracts that fit the same route.')}</div></div>`);
  const read = () => Object.assign(s, { from: $('#jc-from').value.trim(), to: $('#jc-to').value.trim(), pilot: $('#jc-pilot').value, hull: $('#jc-hull') ? Number($('#jc-hull').value) : null,
    m3: Number($('#jc-m3').value), collateral: Number($('#jc-col').value), perJump: Number($('#jc-pj').value), risk: Number($('#jc-risk').value), margin: Number($('#jc-margin').value), back: $('#jc-back').checked, near: Number($('#jc-near').value) });
  if (s.out) drawJfCourier();
  $('#jc-go').onclick = async () => {
    read(); $('#jc-out').innerHTML = String(loadingView('Planning the jumps…'));
    const r = await api.haul.courier(s.from, s.to, { hullId: s.hull, charId: s.pilot ? Number(s.pilot) : null, jdc: 4, jfc: 4, jf: 4, gates: 6, mode: 'balanced', dock: 'prefer', m3: s.m3, collateral: s.collateral, perJump: s.perJump, riskPct: s.risk, margin: s.margin, returnEmpty: s.back });
    if (!r.ok) { $('#jc-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; s.list = null; drawJfCourier();
  };
  $('#jc-find').onclick = async () => {
    read(); if (!s.out) return toast('Price the route first.', true);
    const box = $('#jc-list'); if (box) box.innerHTML = String(loadingView('Reading public courier contracts…'));
    const r = await api.haul.couriersOnRoute(s.from, s.to, { near: s.near, maxM3: 370000 });
    if (!r.ok) { if (box) box.innerHTML = String(errorView(r)); return; }
    s.list = r.data; drawJfCourier();
  };
}
function drawJfCourier() {
  const s = jfcState, d = s.out, box = $('#jc-out'); if (!box) return;
  const p = d.plan;
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Charge', fmtCompact(d.reward) + ' ISK', d.perM3 ? fmtNum(Math.round(d.perM3)) + ' ISK per m³' : '', 'pos')}
      ${stat('Fuel', fmtCompact(d.fuel) + ' ISK', `${p.fuel ? fmtNum(p.fuel.total * d.trips) + ' ' + p.fuel.name : ''}${d.trips === 2 ? ' there and back' : ''}`)}
      ${stat('Your time', fmtCompact(d.time) + ' ISK', `${p.jumps} jumps${p.gates ? ` + ${p.gates} gates` : ''} × ${d.trips} at ${fmtCompact(d.perJump)}`)}
      ${stat('Risk', fmtCompact(d.risk) + ' ISK', `${d.riskPct}% of ${fmtCompact(d.collateral)} collateral`)}</div>
    <div class="dim" style="font-size:12px;margin-bottom:12px">Route: ${p.legs.filter(l => l.kind === 'jump').map(l => l.to).join(' → ')} (${p.ship}, ${p.range.toFixed(1)} LY). Plus ${d.margin}% margin, rounded up to the next 100k. Open the Jump Planner for the full route.</div>
    <div id="jc-list">${s.list ? html`<div class="panel" style="padding:0"><div style="padding:12px 16px 0"><h3>Courier contracts on this route</h3><div class="dim" style="font-size:12px">${s.list.rows.length} of ${fmtNum(s.list.scanned)} public couriers start within ${s.list.near} gates of ${s.from} and end within ${s.list.near} of ${s.to}.</div></div>
      ${s.list.rows.length ? html`<table><thead><tr><th>Pickup</th><th>Drop-off</th><th class="right">m³</th><th class="right">Reward</th><th class="right">vs your price</th><th class="right">Collateral</th><th class="right">Days</th></tr></thead><tbody>
        ${s.list.rows.map(c => html`<tr><td>${c.from.system}${c.from.gates ? html` <span class="dim">(${c.from.gates} gate${c.from.gates === 1 ? '' : 's'})</span>` : ''}<div class="dim" style="font-size:11.5px">${c.from.name}</div></td><td>${c.to.system}${c.to.gates ? html` <span class="dim">(${c.to.gates} gate${c.to.gates === 1 ? '' : 's'})</span>` : ''}<div class="dim" style="font-size:11.5px">${c.to.name}${c.structure ? ' · player structure' : ''}</div></td>
          <td class="right num">${fmtNum(Math.round(c.volume))}</td><td class="right num">${fmtCompact(c.reward)}</td>
          <td class="right">${(() => { const fair = d.perM3 ? d.perM3 * c.volume : d.reward; const pct = fair ? Math.round((c.reward / fair - 1) * 100) : 0; return html`<span class="badge ${pct >= 0 ? 'green' : pct > -25 ? 'gold' : 'red'}">${pct >= 0 ? '+' : ''}${pct}%</span>`; })()}</td>
          <td class="right num">${fmtCompact(c.collateral)}</td><td class="right num">${c.days}</td></tr>`)}</tbody></table>` : html`<div class="dim" style="padding:12px 16px">None right now.</div>`}</div>` : ''}</div>`);
}

// ---------- Cyno check (from the Jump Planner) ----------
async function openCynoCheck(plan) {
  const ids = (plan.waypoints || []).slice();
  const stops = plan.legs.filter(l => l.kind === 'jump').map(l => l.toId).filter(Boolean);
  openModal('Who can light the cynos', html`<div id="cy-box">${loadingView('Checking your pilots’ skills, locations and hangars…')}</div>`, { wide: true });
  const r = await api.haul.cyno(stops.length ? stops : ids);
  const box = document.getElementById('cy-box'); if (!box) return;
  if (!r.ok) { box.innerHTML = String(errorView(r)); return; }
  const d = r.data;
  box.innerHTML = String(html`<div class="dim" style="font-size:12.5px;margin-bottom:10px">${d.trained} of ${d.pilots} pilots have Cynosural Field Theory. Ready means in the system now, with a Cynosural Field Generator and Liquid Ozone there.${d.assetsRead ? '' : ' Hangars couldn’t be read, so generators and ozone aren’t checked.'}</div>
    <table><thead><tr><th>Stop</th><th>Pilots</th></tr></thead><tbody>
    ${d.stops.map(st => html`<tr><td style="white-space:nowrap">${secBadge(st.security)} <b>${st.system}</b><div class="dim" style="font-size:11.5px">${st.region}</div>${st.covered ? html`<span class="badge green">Covered</span>` : html`<span class="badge red">No cyno ready</span>`}</td>
      <td>${st.pilots.length ? st.pilots.map(p => html`<div style="margin-bottom:3px"><b>${p.name}</b> <span class="dim">CFT ${ROMAN[p.cft] || p.cft}</span> · ${p.here ? html`<span class="pos">here</span>` : p.away !== null ? `${p.away} gates away` : 'elsewhere'}
        · ${p.gen ? html`<span class="pos">${p.gen} generator${p.gen === 1 ? '' : 's'}</span>` : html`<span class="neg">no generator here</span>`} · ${p.ozone ? html`<span class="pos">${fmtNum(p.ozone)} ozone</span>` : html`<span class="neg">no ozone here</span>`}${p.ready ? html` <span class="badge green">Ready</span>` : ''}</div>`)
        : html`<span class="dim">None of your pilots within 15 gates with the skill.</span>`}</td></tr>`)}</tbody></table>`);
}

// ---------- Skyhook raid plan (from Raidable Skyhooks) ----------
async function openRaidPlan(sky) {
  openModal(`Raid: ${sky.planet || 'skyhook'} in ${sky.system}`, html`<div id="rd-box">${loadingView('Working out who can get there in time…')}</div>`, { wide: true });
  const pos = await api.ach.locations().catch(() => ({ ok: false }));
  const box = document.getElementById('rd-box'); if (!box) return;
  const pilots = pos && pos.ok ? pos.data : [];
  const rows = [];
  for (const p of pilots) {
    const r = await api.nav.route(p.systemId, sky.systemId, { pref: 'shortest' });
    if (r.ok) rows.push({ ...p, jumps: r.data.jumps, hot: r.data.path.filter(x => x.kills >= 5).length, ls: r.data.ls + r.data.ns });
  }
  rows.sort((a, b) => a.jumps - b.jumps);
  const start = Date.parse(sky.start), end = Date.parse(sky.end), PER_JUMP = 60000;
  box.innerHTML = String(html`<div class="kv" style="font-size:12.5px;margin-bottom:12px"><span class="k">Window</span><span>${eveTime(sky.start)} to ${eveTime(sky.end)}${sky.open ? html` · <span class="badge red">Open now</span>, ${fmtDuration(end - Date.now(), true)} left` : ` · opens in ${fmtDuration(start - Date.now(), true)}`}</span>
      <span class="k">Where</span><span>${secBadge(sky.security)} ${sky.system} · ${sky.region}</span></div>
    ${rows.length ? html`<table><thead><tr><th>Pilot</th><th>From</th><th class="right">Jumps</th><th class="right">About</th><th>Leave by</th><th></th></tr></thead><tbody>
      ${rows.map(p => { const travel = p.jumps * PER_JUMP; const leave = start - travel; const late = Date.now() + travel > end;
        return html`<tr><td><b>${p.name}</b></td><td>${secBadge(p.security)} ${p.system}</td><td class="right num">${p.jumps}${p.hot ? html` <span class="badge red" title="Busy systems on the way">${p.hot}</span>` : ''}</td><td class="right num">${fmtDuration(travel, true)}</td>
          <td>${late ? html`<span class="neg">Too far to make it</span>` : leave <= Date.now() ? html`<span class="pos">Now</span>` : html`${eveTime(new Date(leave).toISOString())}`}</td>
          <td class="right"><button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-rd-dest="${p.id}">Set destination</button></td></tr>`; })}</tbody></table>`
      : emptyBox('No pilot locations. Your pilots need to share their location.')}
    <div class="dim" style="font-size:11.5px;margin-top:8px">Travel is about a minute a jump. Bring a ship that can hold the silo’s contents, and expect the owner to answer the warning.</div>`);
  box.querySelectorAll('[data-rd-dest]').forEach(b => b.onclick = async () => { const r = await api.ui.waypoints(Number(b.dataset.rdDest), [sky.systemId]); toast(r.ok ? `Destination set for ${r.data.pilot}` : r.error, !r.ok); });
}

// ---------- Blue loot ----------
const blState = { from: '', loot: '', maxJumps: 20, pref: 'safer', out: null, rally: null };

async function tBlueLoot() {
  const s = blState;
  if (!s.rally) { const r = await api.haul.rally(); s.rally = r.ok ? r.data : []; }
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Blue loot</h3>
      ${field('From', html`<div style="display:flex;gap:6px"><input type="text" id="bl-from" value="${s.from}" placeholder="Your chain exit or a rally point"><button class="btn btn-ghost" id="bl-me" title="Use a pilot's location">⌖</button></div>`)}
      ${s.rally.length ? html`<div style="display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 10px">${s.rally.map(r => html`<button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-bl-rally="${r.system}" title="${r.note || ''}">⚑ ${r.name}</button>`)}</div>` : ''}
      ${field('Sleeper loot (optional)', html`<textarea id="bl-loot" rows="4" class="mono-area" style="width:100%" placeholder="Paste the loot to see what each buyer pays">${s.loot}</textarea>`)}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Search up to', selOpts('bl-max', s.maxJumps, [[10, '10 jumps'], [20, '20 jumps'], [30, '30 jumps']]))}${field('Route', selOpts('bl-pref', s.pref, [['safer', 'Safer'], ['shortest', 'Shortest'], ['hsonly', 'High-sec only']]))}</div>
      <button class="btn btn-primary" id="bl-go" style="width:100%">Find buyers</button>
      <div style="margin-top:14px"><div class="dim" style="font-size:12px;margin-bottom:6px">Rally points</div>
        ${s.rally.map(r => html`<div class="skill-row" style="font-size:12.5px"><span>⚑ <b>${r.name}</b> · ${r.system}${r.note ? html` <span class="dim">${r.note}</span>` : ''}</span><button class="btn btn-ghost" style="padding:0 6px;font-size:11px" data-bl-del="${r.name}">✕</button></div>`)}
        <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;margin-top:6px"><input type="text" id="bl-rn" placeholder="Name" style="min-width:0"><input type="text" id="bl-rs" placeholder="System" style="min-width:0"><button class="btn btn-ghost" id="bl-radd">Add</button></div></div></div>
    <div id="bl-out">${emptyBox('Where to sell Sleeper loot (Neural Network Analyzers, Sleeper Data Libraries, Ancient Coordinates Databases and Sleeper Drone AI Nexuses): the nearest NPC buy orders from your chain exit or rally point, with the route.')}</div></div>`);
  $('#bl-me').onclick = () => fillFromPilots('#bl-from');
  document.querySelectorAll('[data-bl-rally]').forEach(b => b.onclick = () => { $('#bl-from').value = b.dataset.blRally; });
  document.querySelectorAll('[data-bl-del]').forEach(b => b.onclick = async () => { const r = await api.haul.rallyRemove(b.dataset.blDel); if (r.ok) { s.rally = r.data; tBlueLoot(); } });
  $('#bl-radd').onclick = async () => { const r = await api.haul.rallySet($('#bl-rn').value.trim(), $('#bl-rs').value.trim(), ''); if (!r.ok) return toast(r.error, true); s.rally = r.data; tBlueLoot(); };
  if (s.out) drawBlueLoot();
  $('#bl-go').onclick = async () => {
    Object.assign(s, { from: $('#bl-from').value.trim(), loot: $('#bl-loot').value, maxJumps: Number($('#bl-max').value), pref: $('#bl-pref').value });
    $('#bl-out').innerHTML = String(loadingView('Looking for buy orders…'));
    const r = await api.haul.blueLoot(s.from, { loot: s.loot, maxJumps: s.maxJumps, pref: s.pref });
    if (!r.ok) { $('#bl-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawBlueLoot();
  };
}
function drawBlueLoot() {
  const d = blState.out, box = $('#bl-out'); if (!box) return;
  const best = d.stations[0];
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Nearest buyer', best ? best.system : '—', best ? `${best.jumps} jumps from ${d.from}` : 'none in range')}
      ${stat('Route', d.route ? d.route.jumps + ' jumps' : '—', d.route ? `${d.route.hs} HS · ${d.route.ls} LS · ${d.route.ns} NS` : '')}
      ${stat('Your loot', d.loot.length && best ? fmtCompact(best.value) + ' ISK' : '—', d.loot.length ? 'at the nearest buyer' : 'paste it to price it')}
      ${stat('Buyers found', d.stations.length, `in ${d.regions} region${d.regions === 1 ? '' : 's'}`)}</div>
    ${d.stations.length ? html`<div class="panel" style="padding:0"><table><thead><tr><th>Station</th><th>System</th><th class="right">Jumps</th>${d.types.map(t => html`<th class="right" title="${t.name}">${t.name.split(' ').map(w => w[0]).join('')}</th>`)}${d.loot.length ? html`<th class="right">Your loot</th>` : ''}<th></th></tr></thead><tbody>
      ${d.stations.map(st => html`<tr><td>${st.station}</td><td>${secBadge(st.security)} ${st.system}<div class="dim" style="font-size:11.5px">${st.region}</div></td><td class="right num">${st.jumps}</td>
        ${d.types.map(t => html`<td class="right num">${st.prices[t.typeId] ? fmtCompact(st.prices[t.typeId]) : html`<span class="dim">—</span>`}</td>`)}${d.loot.length ? html`<td class="right num pos">${fmtCompact(st.value)}</td>` : ''}
        <td class="right"><button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-bl-dest="${st.systemId}">Set destination</button></td></tr>`)}</tbody></table></div>`
      : emptyBox('No NPC buy orders for Sleeper loot in range. Try a longer search.')}
    ${d.route && d.route.path.some(p => p.kills >= 5) ? html`<div class="notice" style="margin-top:10px">Busy on the way: ${d.route.path.filter(p => p.kills >= 5).map(p => `${p.name} (${p.kills})`).join(', ')}.</div>` : ''}`);
  box.querySelectorAll('[data-bl-dest]').forEach(b => b.onclick = () => setDestination(Number(b.dataset.blDest)));
}

// ---------- PI templates ----------
const pitState = { data: null, templates: null };

async function tPiTemplates(stillCurrent) {
  setContent(loadingView('Reading your colonies…'));
  const [t, c] = await Promise.all([api.pit.list(), api.pit.colonies()]);
  if (stillCurrent && !stillCurrent()) return;
  if (!c.ok) return setContent(errorView(c));
  pitState.templates = t.ok ? t.data : []; pitState.data = c.data;
  drawPiTemplates();
}
function drawPiTemplates() {
  const s = pitState, d = s.data;
  const drift = d.check.filter(x => x.template && x.diffs.some(y => y.kind === 'missing'));
  setContent(html`<div class="grid grid-4" style="margin-bottom:12px">${stat('Templates', s.templates.length)}${stat('Colonies', d.colonies.length)}${stat('Matching a template', d.check.filter(x => x.template && !x.diffs.length).length, '', 'pos')}${stat('Drifted', drift.length, 'missing something from their template', drift.length ? 'gold' : '')}</div>
    <div class="grid grid-2" style="align-items:start">
    <div class="panel"><h3>Templates</h3>
      ${s.templates.length ? s.templates.map(t => html`<div style="border-bottom:1px solid var(--line);padding:8px 0"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">${t.name}</b><span class="badge">${humanize(t.planetType)}</span>
          <button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-pt-steps="${t.id}">Set-up steps</button><button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-pt-del="${t.id}">✕</button></div>
        <div class="dim" style="font-size:12px;margin-top:3px">${Object.entries(t.extractors).map(([k, n]) => `${n}× extracting ${k}`).concat(Object.entries(t.factories).map(([k, n]) => `${n}× ${k}`)).join(' · ') || 'Empty'}${t.launchpads ? ` · ${t.launchpads} launchpad${t.launchpads === 1 ? '' : 's'}` : ''}${t.ccLevel ? ` · CC ${t.ccLevel}` : ''}</div></div>`)
        : html`<div class="dim">No templates yet. Pick a colony you like on the right and press <b>Save as template</b>.</div>`}</div>
    <div class="panel"><h3>Colonies</h3><table><tbody>
      ${d.check.map(x => html`<tr><td><b>${x.name}</b><div class="dim" style="font-size:11.5px">${x.pilot} · ${humanize(x.type)} · ${x.system}</div></td>
        <td>${!x.template ? html`<span class="dim">No ${humanize(x.type)} template</span>` : !x.diffs.length ? html`<span class="badge green">Matches ${x.template.name}</span>` : html`<span class="badge gold">${x.template.name}</span><div style="font-size:12px;margin-top:3px">${x.diffs.map(y => html`<div class="${y.kind === 'missing' ? 'neg' : 'dim'}">${y.kind === 'missing' ? '− ' : '+ '}${y.text}</div>`)}</div>`}</td>
        <td class="right"><button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-pt-save="${x.charId}:${x.planetId}" data-pt-name="${humanize(x.type)} ${x.name}">Save as template</button></td></tr>`)}</tbody></table></div></div>`);
  document.querySelectorAll('[data-pt-save]').forEach(b => b.onclick = () => {
    const [c, p] = b.dataset.ptSave.split(':').map(Number);
    openModal('Save as template', field('Name', html`<input type="text" id="pt-name" value="${b.dataset.ptName}">`), { submit: 'Save', onSubmit: async () => { const r = await api.pit.save(c, p, $('#pt-name').value.trim()); if (!r.ok) { toast(r.error, true); return true; } toast('Template saved'); tPiTemplates(); } });
  });
  document.querySelectorAll('[data-pt-del]').forEach(b => b.onclick = async () => { const r = await api.pit.remove(b.dataset.ptDel); if (r.ok) tPiTemplates(); });
  document.querySelectorAll('[data-pt-steps]').forEach(b => b.onclick = async () => {
    const r = await api.pit.checklist(b.dataset.ptSteps); if (!r.ok) return toast(r.error, true);
    openModal('Set up a colony from this template', html`<ol class="steps">${r.data.map(x => html`<li>${x}</li>`)}</ol><div class="dim" style="font-size:12px">ESI can’t build colonies, so follow these in game. Once it’s done, the colony shows as matching here.</div>`);
  });
}

// ---------- Corp finder ----------
const cfState = { from: 18, to: 23, where: 'region', place: '', corps: '', out: null };

function tCorpFinder() {
  const s = cfState;
  const hrs = [...Array(24).keys()].map(h => [h, String(h).padStart(2, '0') + ':00']);
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Corp finder</h3>
      <div class="dim" style="font-size:12px;margin-bottom:8px">When you play, in EVE time (now ${new Date().toISOString().slice(11, 16)})</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('From', selOpts('cf-from', s.from, hrs))}${field('To', selOpts('cf-to', s.to, hrs))}</div>
      ${field('Look at corps active in', selOpts('cf-where', s.where, [['region', 'A region'], ['system', 'A system'], ['list', 'My list']]))}
      <div id="cf-place-box">${field(s.where === 'system' ? 'System' : 'Region', html`<input type="text" id="cf-place" value="${s.place}" placeholder="${s.where === 'system' ? 'e.g. Amamake' : 'e.g. Black Rise'}">`)}</div>
      <div id="cf-list-box" ${raw(s.where === 'list' ? '' : 'hidden')}>${field('Corps', html`<textarea id="cf-corps" rows="4" class="mono-area" style="width:100%" placeholder="One corp name per line, e.g. from a recruitment forum">${s.corps}</textarea>`)}</div>
      <button class="btn btn-primary" id="cf-go" style="width:100%">Find corps</button></div>
    <div id="cf-out">${emptyBox('Which corps are busy when you play: each one’s killboard activity by hour, scored by how much of it falls in your hours. Uses zKillboard, so it takes a few seconds per corp.')}</div></div>`);
  $('#cf-where').onchange = e => { s.where = e.target.value; tCorpFinder(); };
  if (s.where === 'list') $('#cf-place-box').hidden = true;
  if (s.out) drawCorpFinder();
  $('#cf-go').onclick = async () => {
    Object.assign(s, { from: Number($('#cf-from').value), to: Number($('#cf-to').value), place: $('#cf-place').value.trim(), corps: $('#cf-corps').value });
    $('#cf-out').innerHTML = String(loadingView('Reading zKillboard (about a second per corp)…'));
    const r = await api.corpFinder({ from: s.from, to: s.to, region: s.where === 'region' ? s.place : null, system: s.where === 'system' ? s.place : null, corps: s.where === 'list' ? s.corps : '' });
    if (!r.ok) { $('#cf-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawCorpFinder();
  };
}
function cfBars(hrs, from, to) {
  const m = Math.max(1, ...hrs); const inW = h => (from <= to ? h >= from && h < to : h >= from || h < to);
  return raw(`<svg viewBox="0 0 240 30" width="240" height="30">${hrs.map((v, h) => `<rect x="${h * 10}" y="${30 - (v / m) * 28}" width="8" height="${Math.max(1, (v / m) * 28)}" fill="${inW(h) ? 'var(--accent)' : 'var(--line-2)'}"/>`).join('')}</svg>`);
}
function drawCorpFinder() {
  const d = cfState.out, box = $('#cf-out'); if (!box) return;
  box.innerHTML = String(html`<div class="dim" style="font-size:12.5px;margin-bottom:10px">${d.rows.length} corps from ${d.source}, scored for ${String(d.from).padStart(2, '0')}:00–${String(d.to).padStart(2, '0')}:00 EVE time. Bars are kills by hour of the day; your hours are highlighted.</div>
    <div class="panel" style="padding:0"><table><thead><tr><th>Corp</th><th>Activity by hour (EVE)</th><th class="right">In your hours</th><th class="right">Peak</th><th class="right">Kills / losses</th><th class="right">Members</th><th></th></tr></thead><tbody>
    ${d.rows.map(c => html`<tr><td><b>${c.name}</b> ${c.ticker ? html`<span class="dim">[${c.ticker}]</span>` : ''}${c.recruiting ? html` <span class="badge green">Recruiting</span>` : ''}${c.warEligible ? html` <span class="badge gold">War eligible</span>` : ''}</td>
      <td>${cfBars(c.hours, d.from, d.to)}</td><td class="right num ${c.share >= 0.4 ? 'pos' : ''}">${Math.round(c.share * 100)}%</td><td class="right num">${c.peak !== null ? String(c.peak).padStart(2, '0') + ':00' : '—'}</td>
      <td class="right num">${fmtNum(c.kills)} / ${fmtNum(c.losses)}</td><td class="right num">${c.members ? fmtNum(c.members) : '—'}</td>
      <td class="right" style="white-space:nowrap"><a href="#" class="badge" data-link="https://zkillboard.com/corporation/${c.id}/">zKill ↗</a></td></tr>`)}</tbody></table></div>`);
}

// ---------- Combat simulator ----------
const simState = { a: { eft: '', charId: '', overload: false, applied: 100 }, b: { eft: '', charId: '', overload: false, applied: 100 }, heat: 60, seconds: 600, out: null, fits: null };

async function tCombatSim() {
  const s = simState;
  if (!s.fits) { const r = await api.fitlib.list(); s.fits = r.ok ? r.data.fits : []; }
  const sideForm = (k, title) => { const x = s[k]; return html`<div class="panel"><h3>${title}</h3>
      ${s.fits.length ? field('From the Fit Library', html`<select id="sm-${k}-lib"><option value="">Pick a fit…</option>${s.fits.map((f, i) => html`<option value="${i}">${f.ship}: ${f.name}</option>`)}</select>`) : ''}
      ${field('Fit (EFT)', html`<textarea id="sm-${k}-eft" rows="8" class="mono-area" style="width:100%" placeholder="[Ship, Name]&#10;…">${x.eft}</textarea>`)}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field('Skills', html`<select id="sm-${k}-pilot"><option value="">All V</option>${state.characters.filter(c => !c.needsReauth).map(c => html`<option value="${c.id}" ${raw(String(c.id) === String(x.charId) ? 'selected' : '')}>${c.name}</option>`)}</select>`)}
        ${field('Damage that lands %', numBox(`sm-${k}-app`, x.applied, 'min="0" max="100"'))}</div>
      <label class="check"><input type="checkbox" id="sm-${k}-hot" ${raw(x.overload ? 'checked' : '')}> Overheat everything</label></div>`; };
  setContent(html`<div class="grid grid-2" style="align-items:start">${sideForm('a', 'Your ship')}${sideForm('b', 'Their ship')}</div>
    <div class="toolbar" style="margin:4px 0 12px;gap:10px;flex-wrap:wrap"><span class="dim">Overheat lasts</span>${numBox('sm-heat', s.heat, 'min="0" max="600"', '70px')}<span class="dim">s · fight up to</span>${numBox('sm-sec', s.seconds, 'min="30" max="1800"', '80px')}<span class="dim">s</span>
      <span style="flex:1"></span><button class="btn btn-ghost" id="sm-swap">⇄ Swap</button><button class="btn btn-primary" id="sm-go">Fight</button></div>
    <div id="sm-out">${s.out ? '' : emptyBox('Two fits shoot each other: damage split by type against the other’s resists, repairs while the capacitor lasts, and overheating until it burns out. Change a module and fight again to see what helps.')}</div>`);
  for (const k of ['a', 'b']) { const sel = $(`#sm-${k}-lib`); if (sel) sel.onchange = () => { const f = s.fits[Number(sel.value)]; if (f) $(`#sm-${k}-eft`).value = f.eft; }; }
  const read = () => { for (const k of ['a', 'b']) Object.assign(s[k], { eft: $(`#sm-${k}-eft`).value, charId: $(`#sm-${k}-pilot`).value, overload: $(`#sm-${k}-hot`).checked, applied: Number($(`#sm-${k}-app`).value) }); s.heat = Number($('#sm-heat').value); s.seconds = Number($('#sm-sec').value); };
  $('#sm-swap').onclick = () => { read(); [s.a, s.b] = [s.b, s.a]; s.out = null; tCombatSim(); };
  if (s.out) drawCombatSim();
  $('#sm-go').onclick = async () => {
    read(); $('#sm-out').innerHTML = String(loadingView('Working out both fits and fighting…'));
    const side = x => ({ eft: x.eft, charId: x.charId ? Number(x.charId) : null, overload: x.overload, applied: x.applied });
    const r = await api.sim.run(side(s.a), side(s.b), { heatSeconds: s.heat, seconds: s.seconds });
    if (!r.ok) { $('#sm-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawCombatSim();
  };
}
function simChart(series, total) {
  const w = 820, h = 200, L = 40, R = 10, T = 10, B = 24;
  const X = t => L + (t / Math.max(1, total)) * (w - L - R), Y = p => T + (1 - p / 100) * (h - T - B);
  const path = k => series.map((r, i) => (i ? 'L' : 'M') + X(r.t).toFixed(1) + ',' + Y(r[k]).toFixed(1)).join(' ');
  return raw(`<svg viewBox="0 0 ${w} ${h}" class="chart" preserveAspectRatio="none">${[0, 25, 50, 75, 100].map(p => `<line x1="${L}" x2="${w - R}" y1="${Y(p)}" y2="${Y(p)}" class="cgrid"/><text x="${L - 6}" y="${Y(p) + 4}" class="cy">${p}%</text>`).join('')}
    ${[0, 0.25, 0.5, 0.75, 1].map(f => `<text x="${X(f * total)}" y="${h - 6}" class="cx">${Math.round(f * total)}s</text>`).join('')}
    <path d="${path('p0')}" class="cline c0"/><path d="${path('p1')}" class="cline" style="stroke:var(--gold)"/></svg>`);
}
function drawCombatSim() {
  const d = simState.out, box = $('#sm-out'); if (!box) return;
  const [A, B] = d.sides;
  const last = d.series[d.series.length - 1] || { t: d.seconds };
  const secs = n => (n >= 120 ? `${Math.floor(n / 60)}m ${n % 60}s` : `${n}s`);
  const verdict = d.winner === null ? (A.diedAt || B.diedAt ? 'Both die together' : `Nobody dies in ${d.seconds} s: neither out-damages the other's repairs`) : `${d.sides[d.winner].label} wins in ${secs(Math.min(A.diedAt || 1e9, B.diedAt || 1e9))}`;
  const col = (x, i) => html`<div class="panel"><h3>${i === 0 ? 'Your ship' : 'Their ship'}: ${x.ship}</h3><div class="kv" style="font-size:12.5px">
      <span class="k">DPS</span><span>${fmtNum(Math.round(x.dps))}${x.dpsHot ? ` (${fmtNum(Math.round(x.dpsHot))} overheated)` : ''} · ${x.applied}% lands</span>
      <span class="k">Damage split</span><span>EM ${Math.round(x.profile.em)} · Th ${Math.round(x.profile.th)} · Kin ${Math.round(x.profile.ki)} · Exp ${Math.round(x.profile.ex)}</span>
      <span class="k">Into their tank</span><span>${fmtNum(Math.round(x.effective.shield))} on shield · ${fmtNum(Math.round(x.effective.armor))} on armour · ${fmtNum(Math.round(x.effective.hull))} on hull</span>
      <span class="k">HP</span><span>${fmtNum(Math.round(x.hp.shield))} / ${fmtNum(Math.round(x.hp.armor))} / ${fmtNum(Math.round(x.hp.hull))} · ${fmtCompact(x.ehp)} EHP</span>
      <span class="k">Repairs</span><span>${[['shield', x.rep.shield], ['armour', x.rep.armor], ['hull', x.rep.hull]].filter(r => r[1] > 0.5).map(r => `${fmtNum(Math.round(r[1]))}/s ${r[0]}`).join(' · ') || 'none'}${x.cap.stable ? ' · cap stable' : x.cap.lastsSeconds !== null ? ` · cap lasts ${fmtDuration(x.cap.lastsSeconds * 1000, true)}` : ''}</span>
      <span class="k">Result</span><span class="${x.diedAt ? 'neg' : 'pos'}">${x.diedAt ? `Dies at ${secs(x.diedAt)}` : `${Math.round(x.left)}% left`} · dealt ${fmtNum(Math.round(x.dealt))}</span></div></div>`;
  box.innerHTML = String(html`<div class="notice" style="margin-bottom:12px"><b>${verdict}.</b></div>
    <div class="panel" style="margin-bottom:12px"><div style="display:flex;gap:14px;font-size:12.5px;margin-bottom:6px"><span><i style="display:inline-block;width:14px;height:3px;background:var(--accent);vertical-align:middle;margin-right:5px"></i>${A.label}</span><span><i style="display:inline-block;width:14px;height:3px;background:var(--gold);vertical-align:middle;margin-right:5px"></i>${B.label}</span><span class="dim">HP left over time</span></div>${simChart(d.series, last.t || d.seconds)}</div>
    <div class="grid grid-2">${col(A, 0)}${col(B, 1)}</div>
    <div class="dim" style="font-size:11.5px;margin-top:8px">A rough guide: range, tracking, speed, ewar and drones being shot aren’t modelled. Set “damage that lands” lower for a ship that can’t apply all of it. Fits calculated with EVEShip.fit’s engine.</div>`);
}
