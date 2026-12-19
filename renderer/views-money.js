'use strict';
/* Money tools: Sell Plan (best hub or buy order per item after tax), Loot Split (price loot, split by attendance)
 * and Live Mining (m³/h and ISK/h per pilot from the game logs). */

const HUB_LIST = ['Jita', 'Amarr', 'Dodixie', 'Rens', 'Hek'];
const numIn = (id, v, w = 70, extra = '') => html`<input type="number" id="${id}" value="${v}" ${raw(extra)} style="width:${w}px">`;

// ---------- Sell plan ----------
const sellState = { text: '', charId: null, hubs: HUB_LIST.slice(), from: '', tax: '', broker: '', out: null };

function tSellPlan() {
  const s = sellState;
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Sell plan</h3>
      ${field('Items', html`<textarea id="sp-text" rows="10" class="mono-area" style="width:100%" placeholder="Select items in your inventory, Ctrl+A, Ctrl+C, paste here">${s.text}</textarea>`)}
      ${field('Fees from', pilotSelect('sp-pilot', s.charId, 'Max skills (V)'))}
      <div style="display:flex;gap:10px">${field('Sales tax %', numIn('sp-tax', s.tax, 80, 'step="0.01" min="0" max="20" placeholder="auto"'))}${field('Broker fee %', numIn('sp-broker', s.broker, 80, 'step="0.01" min="0" max="20" placeholder="auto"'))}</div>
      <div class="dim" style="font-size:12px;margin:-4px 0 6px">Hubs to compare</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">${HUB_LIST.map(h => html`<label class="check" style="margin:0"><input type="checkbox" data-sp-hub="${h}" ${raw(s.hubs.includes(h) ? 'checked' : '')}> ${h}</label>`)}</div>
      ${field('I\u2019m at', html`<select id="sp-from" class="crumb-select"><option value="">Anywhere</option>${HUB_LIST.map(h => html`<option ${raw(h === s.from ? 'selected' : '')}>${h}</option>`)}</select>`)}
      <button class="btn btn-primary" id="sp-go" style="width:100%">Make a sell plan</button></div>
    <div id="sp-out">${s.out ? '' : emptyBox('Paste your loot or hangar to see where each item sells best after tax: straight into a buy order, or listed as a sell order.')}</div></div>`);
  if (s.out) drawSellPlan();
  $('#sp-go').onclick = async () => {
    Object.assign(s, { text: $('#sp-text').value, charId: Number($('#sp-pilot').value) || null, tax: $('#sp-tax').value, broker: $('#sp-broker').value, from: $('#sp-from').value,
      hubs: [...document.querySelectorAll('[data-sp-hub]')].filter(c => c.checked).map(c => c.dataset.spHub) });
    if (!s.hubs.length) return toast('Tick at least one hub.', true);
    $('#sp-out').innerHTML = String(loadingView('Checking ' + s.hubs.join(', ') + '…'));
    const r = await api.money.sellPlan(s.text, { charId: s.charId, hubs: s.hubs, from: s.from || null, salesTax: s.tax === '' ? undefined : Number(s.tax), brokerFee: s.broker === '' ? undefined : Number(s.broker) });
    if (!r.ok) { $('#sp-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawSellPlan();
  };
}

function drawSellPlan() {
  const d = sellState.out, box = $('#sp-out'); if (!box) return;
  const opt = o => o ? html`<span class="num">${fmtCompact(o.unit)}</span> <span class="dim">${o.hub}</span>` : html`<span class="dim">—</span>`;
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Following the plan', fmtCompact(d.totals.plan) + ' ISK', 'after tax and fees', 'pos')}
      ${stat('Sell it all instantly', fmtCompact(d.totals.instant) + ' ISK', 'best buy order per item')}
      ${stat('Best single hub', d.bestSingleHub ? fmtCompact(d.bestSingleHub.value) + ' ISK' : '—', d.bestSingleHub ? 'all to buy orders in ' + d.bestSingleHub.hub : '')}
      ${d.totals.home !== null ? stat('Instantly, where you are', fmtCompact(d.totals.home) + ' ISK', sellState.from) : stat('Volume', fmtNum(Math.round(d.totals.volume)) + ' m³', fmtNum(d.rows.length) + ' item types')}</div>
    <div class="dim" style="font-size:12px;margin:-4px 0 10px">Sales tax ${d.fees.salesTax.toFixed(2)}% · broker fee ${d.fees.brokerFee.toFixed(2)}% (${d.fees.from}). A sell order is suggested only when it beats the buy order by more than 10%.</div>
    ${d.haul.length > 1 ? html`<div class="panel" style="margin-bottom:12px"><h3>Where it goes</h3><table><thead><tr><th>Hub</th><th class="right">Items</th><th class="right">Volume</th><th class="right">Value</th><th>How</th></tr></thead><tbody>
      ${d.haul.map(h => html`<tr><td>${h.hub}</td><td class="right num">${h.items}</td><td class="right num">${fmtNum(Math.round(h.volume))} m³</td><td class="right num">${fmtCompact(h.value)}</td><td class="dim">${[h.instant ? h.instant + ' to buy orders' : '', h.orders ? h.orders + ' as sell orders' : ''].filter(Boolean).join(' · ')}</td></tr>`)}</tbody></table></div>` : ''}
    <div class="panel" style="padding:0"><table><thead><tr><th>Item</th><th class="right">Qty</th><th class="right">Best buy order</th><th class="right">Best sell order</th><th>Plan</th><th class="right">You get</th></tr></thead><tbody>
      ${d.rows.map(r => xRow('sp-' + r.typeId, html`<td>${icon(r.typeId)}${r.name}${r.thin ? html` <span class="badge gold" title="The best buy order won't take all of them">thin</span>` : ''}</td><td class="right num">${fmtNum(r.qty)}</td>
        <td class="right">${opt(r.instant)}</td><td class="right">${opt(r.order)}</td>
        <td style="white-space:nowrap">${r.pick ? html`<span class="badge ${r.pick.how === 'instant' ? 'green' : 'accent'}">${r.pick.how === 'instant' ? 'Sell now' : 'List'}</span> ${r.pick.hub}` : html`<span class="dim">No market</span>`}</td>
        <td class="right num">${fmtCompact(r.pickTotal)}</td>`,
        html`<table><thead><tr><th>Hub</th><th class="right">Buy order</th><th class="right">Sell order</th></tr></thead><tbody>${Object.entries(r.byHub).map(([h, p]) => html`<tr><td>${h}</td><td class="right num">${p.buy ? fmtNum(Math.round(p.buy)) : '—'}</td><td class="right num">${p.sell ? fmtNum(Math.round(p.sell)) : '—'}</td></tr>`)}</tbody></table>`, 6))}</tbody></table></div>
    ${d.unknown.length ? html`<div class="notice" style="margin-top:10px">Not recognised: ${d.unknown.slice(0, 12).join(', ')}${d.unknown.length > 12 ? '…' : ''}</div>` : ''}`);
}

// ---------- Fleet loot split ----------
const lootState = { loot: '', members: '', mode: 'minutes', basis: 'buy', hub: 'Jita', corpCut: 0, buyback: 100, roundTo: 1000, out: null, fleets: null };

async function tLootSplit() {
  const s = lootState;
  if (!s.fleets) { const f = await api.money.fleets(); s.fleets = f.ok ? f.data : []; }
  setContent(html`<div class="ind-layout"><div class="panel ind-form"><h3>Loot split</h3>
      ${field('Loot', html`<textarea id="ls-loot" rows="7" class="mono-area" style="width:100%" placeholder="Select the loot in the hangar or container, Ctrl+A, Ctrl+C, paste here">${s.loot}</textarea>`)}
      ${field('Fleet members', html`<textarea id="ls-members" rows="6" class="mono-area" style="width:100%" placeholder="One per line: name, then minutes or shares\nMr Frank 90\nKayou Aldeshaar 45">${s.members}</textarea>`)}
      ${s.fleets.length ? field('Fill from a tracked fleet', html`<select id="ls-fleet" class="crumb-select"><option value="">Pick a fleet…</option>${s.fleets.map((f, i) => html`<option value="${i}">${f.name} · ${fmtDay(f.startedAt)} · ${f.members.length} pilots</option>`)}</select>`) : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${field('Split by', html`<select id="ls-mode" class="crumb-select"><option value="minutes" ${raw(s.mode === 'minutes' ? 'selected' : '')}>Minutes in fleet</option><option value="shares" ${raw(s.mode === 'shares' ? 'selected' : '')}>Shares</option></select>`)}
        ${field('Price at', html`<select id="ls-hub" class="crumb-select">${HUB_LIST.map(h => html`<option ${raw(h === s.hub ? 'selected' : '')}>${h}</option>`)}</select>`)}
        ${field('Using', html`<select id="ls-basis" class="crumb-select">${[['buy', 'Buy orders'], ['split', 'Buy/sell split'], ['sell', 'Sell orders']].map(([v, l]) => html`<option value="${v}" ${raw(v === s.basis ? 'selected' : '')}>${l}</option>`)}</select>`)}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${field('Buyback %', numIn('ls-bb', s.buyback, 70, 'min="0" max="100"'))}${field('Corp cut %', numIn('ls-cut', s.corpCut, 70, 'min="0" max="100"'))}
        ${field('Round to', html`<select id="ls-round" class="crumb-select">${[[1, '1 ISK'], [1000, '1k'], [100000, '100k'], [1000000, '1m']].map(([v, l]) => html`<option value="${v}" ${raw(v === s.roundTo ? 'selected' : '')}>${l}</option>`)}</select>`)}</div>
      <button class="btn btn-primary" id="ls-go" style="width:100%">Split it</button></div>
    <div id="ls-out">${emptyBox('Price the loot, take the corp cut, and split the rest by how long each pilot was in fleet.')}</div></div>`);
  if (s.out) drawLootSplit();
  if ($('#ls-fleet')) $('#ls-fleet').onchange = e => { const f = s.fleets[Number(e.target.value)]; if (!f) return; $('#ls-members').value = f.members.map(m => `${m.name}\t${m.minutes}`).join('\n'); $('#ls-mode').value = 'minutes'; };
  $('#ls-go').onclick = async () => {
    Object.assign(s, { loot: $('#ls-loot').value, members: $('#ls-members').value, mode: $('#ls-mode').value, hub: $('#ls-hub').value, basis: $('#ls-basis').value,
      buyback: Number($('#ls-bb').value), corpCut: Number($('#ls-cut').value), roundTo: Number($('#ls-round').value) });
    $('#ls-out').innerHTML = String(loadingView('Pricing the loot…'));
    const r = await api.money.lootSplit({ loot: s.loot, membersText: s.members, mode: s.mode, hub: s.hub, basis: s.basis, buyback: s.buyback, corpCut: s.corpCut, roundTo: s.roundTo });
    if (!r.ok) { $('#ls-out').innerHTML = String(errorView(r)); return; }
    s.out = r.data; drawLootSplit();
  };
}

function drawLootSplit() {
  const d = lootState.out, box = $('#ls-out'); if (!box) return;
  const unit = d.mode === 'minutes' ? 'min' : 'shares';
  box.innerHTML = String(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Loot value', fmtCompact(d.gross) + ' ISK', `${d.hub} ${d.basis === 'buy' ? 'buy' : d.basis === 'sell' ? 'sell' : 'split'} · ${fmtNum(Math.round(d.volume))} m³`)}
      ${stat('Corp cut', fmtCompact(d.corpCut) + ' ISK', d.payout < d.gross ? `after ${fmtCompact(d.gross - d.payout)} buyback discount` : '')}
      ${stat('To split', fmtCompact(d.pool) + ' ISK', `${d.shares.length} pilots`, 'pos')}
      ${stat('Per ' + (d.mode === 'minutes' ? 'hour' : 'share'), fmtCompact(d.pool / d.totalWeight * (d.mode === 'minutes' ? 60 : 1)) + ' ISK', d.leftover > 0 ? fmtCompact(d.leftover) + ' left over from rounding' : '')}</div>
    <div class="panel"><div style="display:flex;align-items:center;margin-bottom:8px"><h3 style="margin:0;flex:1">Payouts</h3><button class="btn btn-ghost" id="ls-copy">Copy payouts</button></div>
      <table><thead><tr><th>Pilot</th><th class="right">${d.mode === 'minutes' ? 'Minutes' : 'Shares'}</th><th class="right">Share</th><th class="right">ISK</th></tr></thead><tbody>
      ${d.shares.map(x => html`<tr><td>${x.name}</td><td class="right num">${fmtNum(x.weight)}</td><td class="right num">${x.pct.toFixed(1)}%</td><td class="right num">${fmtNum(x.isk)}</td></tr>`)}</tbody></table></div>
    <div class="panel" style="margin-top:12px"><h3>Loot</h3><table><thead><tr><th>Item</th><th class="right">Qty</th><th class="right">Each</th><th class="right">Value</th></tr></thead><tbody>
      ${d.rows.slice(0, 60).map(r => html`<tr><td>${icon(r.typeId)}${r.name}</td><td class="right num">${fmtNum(r.qty)}</td><td class="right num">${fmtCompact(r.unit)}</td><td class="right num">${fmtCompact(r.value)}</td></tr>`)}</tbody></table>
      ${d.rows.length > 60 ? html`<div class="dim" style="font-size:12px;margin-top:6px">…and ${d.rows.length - 60} more</div>` : ''}</div>
    ${d.unknown.length ? html`<div class="notice" style="margin-top:10px">Not recognised: ${d.unknown.slice(0, 12).join(', ')}</div>` : ''}`);
  $('#ls-copy').onclick = () => { navigator.clipboard.writeText(d.shares.map(x => `${x.name}\t${x.isk}`).join('\n')); toast(`Copied ${d.shares.length} payouts (${unit === 'min' ? 'minutes' : 'shares'} split)`); };
}

// ---------- Live mining ----------
const lmState = { snap: null, hub: 'Jita', basis: 'buy' };
if (api.livemine && api.livemine.onLive) api.livemine.onLive(d => { lmState.snap = d; if (state.view === 'tools' && state.toolsTab === 't-livemine') drawLiveMine(); });

async function tLiveMine() {
  const r = await api.livemine.snapshot();
  if (!r.ok) return setContent(errorView(r));
  lmState.snap = r.data; drawLiveMine();
}

function drawLiveMine() {
  const s = lmState, d = s.snap; if (!d) return;
  const t = d.totals;
  setContent(html`<div class="toolbar" style="margin-bottom:12px;gap:10px;flex-wrap:wrap">
      ${d.on ? html`<button class="btn btn-ghost" id="lm-stop">Stop</button><button class="btn btn-ghost" id="lm-reset">Start over</button><span class="badge green">Watching game logs</span> <span class="dim" style="font-size:12.5px">since ${timeAgo(d.startedAt)}</span>`
        : html`<button class="btn btn-primary" id="lm-start">Start</button>
          <select id="lm-hub" class="crumb-select" style="width:auto">${HUB_LIST.map(h => html`<option ${raw(h === s.hub ? 'selected' : '')}>${h}</option>`)}</select>
          <select id="lm-basis" class="crumb-select" style="width:auto"><option value="buy" ${raw(s.basis === 'buy' ? 'selected' : '')}>Ore at buy orders</option><option value="sell" ${raw(s.basis === 'sell' ? 'selected' : '')}>Ore at sell orders</option></select>`}
      <span style="flex:1"></span><span class="dim" style="font-size:12px">Priced at ${d.hub} ${d.basis}</span></div>
    <div class="grid grid-4" style="margin-bottom:12px">
      ${stat('m³ an hour', fmtNum(Math.round(t.m3h)), `${fmtNum(Math.round(t.m3hNow))} in the last 10 min`)}
      ${stat('ISK an hour', fmtCompact(t.iskh), `${fmtCompact(t.iskhNow)} in the last 10 min`, 'pos')}
      ${stat('Mined', fmtNum(Math.round(t.m3)) + ' m³', fmtCompact(t.isk) + ' ISK')}
      ${stat('Residue', fmtNum(Math.round(t.residue)) + ' units', t.residueIsk ? fmtCompact(t.residueIsk) + ' ISK wasted' : 'crystal waste', t.residue ? 'gold' : '')}</div>
    ${d.pilots.length ? html`<div class="panel" style="padding:0"><table><thead><tr><th>Pilot</th><th class="right">m³/h</th><th class="right">ISK/h</th><th class="right">Last 10 min</th><th class="right">Mined</th><th class="right">Cycles</th><th class="right">Last cycle</th></tr></thead><tbody>
      ${d.pilots.map(p => xRow('lm-' + p.name, html`<td>${p.name}</td><td class="right num">${fmtNum(Math.round(p.m3h))}</td><td class="right num pos">${fmtCompact(p.iskh)}</td>
        <td class="right num">${fmtCompact(p.iskhNow)}/h</td><td class="right num">${fmtNum(Math.round(p.m3))} m³</td><td class="right num">${p.cycles}</td>
        <td class="right ${p.lastAt && Date.now() - p.lastAt > 300000 ? 'neg' : 'dim'}">${p.lastAt ? timeAgo(p.lastAt) : '—'}</td>`,
        html`<table><thead><tr><th>Ore</th><th class="right">Units</th><th class="right">m³</th><th class="right">ISK</th><th class="right">Per cycle</th></tr></thead><tbody>
          ${p.ores.map(o => html`<tr><td>${icon(o.typeId)}${o.name}</td><td class="right num">${fmtNum(o.units)}</td><td class="right num">${fmtNum(Math.round(o.m3))}</td><td class="right num">${fmtCompact(o.isk)}</td><td class="right num">${fmtNum(Math.round(o.units / o.cycles))}</td></tr>`)}</tbody></table>
          ${p.residue ? html`<div class="dim" style="font-size:12px;margin-top:6px">${fmtNum(p.residue)} units lost as residue${p.residueIsk ? `, about ${fmtCompact(p.residueIsk)} ISK` : ''}.</div>` : ''}`, 7))}</tbody></table></div>`
      : emptyBox(d.on ? 'Waiting for the first mining cycle. Each pilot shows up after their first cycle finishes.' : 'Press Start, then mine. Every pilot on this PC with EVE running is counted from their game log.')}
    <div class="dim" style="font-size:11.5px;margin-top:8px">Reads EVE’s game logs (Documents\\EVE\\logs\\Gamelogs) every few seconds. Rates count from each pilot’s first cycle.</div>`);
  if ($('#lm-start')) $('#lm-start').onclick = async () => { s.hub = $('#lm-hub').value; s.basis = $('#lm-basis').value; const r = await api.livemine.start({ hub: s.hub, basis: s.basis }); if (r.ok) { s.snap = r.data; drawLiveMine(); } else toast(r.error, true); };
  if ($('#lm-stop')) $('#lm-stop').onclick = async () => { const r = await api.livemine.stop(); if (r.ok) { s.snap = r.data; drawLiveMine(); } };
  if ($('#lm-reset')) $('#lm-reset').onclick = async () => { const r = await api.livemine.reset(); if (r.ok) { s.snap = r.data; drawLiveMine(); } };
}
