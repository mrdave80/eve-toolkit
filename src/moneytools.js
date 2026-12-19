'use strict';
/* Money tools:
   - Sell plan: paste items, see the best place to sell each one after tax, either instantly to a buy order or
     by listing a sell order, across the five trade hubs, and what to haul where.
   - Fleet loot split: price a loot paste and split it by attendance (minutes or shares), after a corp cut. */
const sde = require('./sde');
const market = require('./market');
const appraise = require('./appraise');
const stationtrade = require('./stationtrade');
const ws = require('./workspace');

const HUBS = Object.keys(market.HUBS);

/**
 * o: { charId, hubs: ['Jita', ...], salesTax, brokerFee (both %, from the pilot's skills when missing), from (hub you're in) }
 */
async function sellPlan(text, o = {}) {
  const parsed = appraise.parseItems(text);
  if (!parsed.items.length) throw new Error(parsed.unknown.length ? `Couldn't recognise: ${parsed.unknown.slice(0, 5).join(', ')}` : 'Paste some items first (Ctrl+A, Ctrl+C in your inventory).');
  const fees = await stationtrade.feesFor(o.charId || null);
  const tax = (o.salesTax !== undefined && o.salesTax !== null && o.salesTax !== '' ? Number(o.salesTax) : fees.salesTax) / 100;
  const broker = (o.brokerFee !== undefined && o.brokerFee !== null && o.brokerFee !== '' ? Number(o.brokerFee) : fees.brokerFee) / 100;
  const hubs = (Array.isArray(o.hubs) && o.hubs.length ? o.hubs : HUBS).filter(h => market.HUBS[h]);
  const ids = parsed.items.map(i => i.typeId);
  const byHub = {};
  for (const h of hubs) byHub[h] = await market.prices(ids, h);
  const rows = parsed.items.map(i => {
    const t = sde.type(i.typeId) || {};
    const opts = [];
    for (const h of hubs) {
      const p = byHub[h][i.typeId] || {};
      if (p.buy) opts.push({ hub: h, how: 'instant', unit: p.buy * (1 - tax), gross: p.buy, depth: p.buyVolume || 0 });
      if (p.sell) opts.push({ hub: h, how: 'order', unit: Math.max(0, p.sell - 0.01) * (1 - tax - broker), gross: p.sell, depth: p.sellVolume || 0 });
    }
    const best = (list) => list.sort((a, b) => b.unit - a.unit)[0] || null;
    const instant = best(opts.filter(x => x.how === 'instant'));
    const order = best(opts.filter(x => x.how === 'order'));
    const home = o.from && hubs.includes(o.from) ? opts.find(x => x.hub === o.from && x.how === 'instant') || null : null;
    const pick = order && instant && order.unit > instant.unit * 1.1 ? order : instant || order;
    const thin = instant && instant.depth && instant.depth < i.qty;
    return {
      typeId: i.typeId, name: t.name || 'Type ' + i.typeId, qty: i.qty, volume: (t.volume || 0) * i.qty,
      instant, order, home, pick, thin: !!thin,
      instantTotal: instant ? instant.unit * i.qty : 0, orderTotal: order ? order.unit * i.qty : 0, pickTotal: pick ? pick.unit * i.qty : 0, homeTotal: home ? home.unit * i.qty : 0,
      byHub: Object.fromEntries(hubs.map(h => { const p = byHub[h][i.typeId] || {}; return [h, { buy: p.buy ?? null, sell: p.sell ?? null }]; }))
    };
  }).sort((a, b) => b.pickTotal - a.pickTotal);
  // What to haul where, if you follow the plan
  const haul = {};
  for (const r of rows) if (r.pick) { const k = r.pick.hub; const h = haul[k] = haul[k] || { hub: k, items: 0, value: 0, volume: 0, instant: 0, orders: 0 }; h.items++; h.value += r.pickTotal; h.volume += r.volume; h[r.pick.how === 'instant' ? 'instant' : 'orders']++; }
  const sum = k => rows.reduce((n, r) => n + r[k], 0);
  const oneHub = hubs.map(h => ({ hub: h, value: rows.reduce((n, r) => { const p = byHub[h][r.typeId] || {}; return n + (p.buy ? p.buy * (1 - tax) * r.qty : 0); }, 0) })).sort((a, b) => b.value - a.value);
  return {
    rows, unknown: parsed.unknown, hubs, fees: { salesTax: tax * 100, brokerFee: broker * 100, from: o.salesTax !== undefined && o.salesTax !== '' ? 'Your numbers' : fees.from },
    totals: { plan: sum('pickTotal'), instant: sum('instantTotal'), orders: sum('orderTotal'), home: o.from ? sum('homeTotal') : null, volume: sum('volume') },
    haul: Object.values(haul).sort((a, b) => b.value - a.value), bestSingleHub: oneHub[0] || null, oneHub
  };
}

/** Tracked fleets (from the fleet tracker) to fill a split from. */
function trackedFleets() {
  return (ws.get().fleets || []).slice(-30).reverse().map(f => ({ id: f.id, name: f.name, startedAt: f.startedAt, endedAt: f.endedAt, polls: f.polls || 0,
    members: (f.participants || []).map(p => ({ name: p.name, minutes: p.seenPolls || 0 })) }));
}

/** "Name 45" (minutes), "Name x2" / "Name 2 shares", or just "Name" (one share). Tab-separated fleet window pastes work too. */
function parseMembers(text, mode = 'minutes') {
  const out = new Map();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const cols = line.split('\t').map(c => c.trim()).filter(Boolean);
    let name = cols[0], w = null, m;
    if (cols.length === 1) {
      if ((m = /^(.+?)\s+x\s*(\d+(?:\.\d+)?)$/i.exec(line)) || (m = /^(.+?)\s+(\d+(?:\.\d+)?)\s*(?:shares?|min(?:utes)?|m|%)?$/i.exec(line))) { name = m[1].trim(); w = Number(m[2]); }
    } else {
      const n = cols.slice(1).map(c => Number(c.replace(/[^\d.]/g, ''))).find(v => isFinite(v) && v > 0);
      if (n) w = n;
    }
    if (!name) continue;
    if (w === null) w = mode === 'minutes' ? 60 : 1;
    out.set(name, (out.get(name) || 0) + w);
  }
  return [...out.entries()].map(([name, weight]) => ({ name, weight }));
}

/**
 * o: { loot (paste), hub, basis: 'buy'|'sell'|'split', members: [{name, weight}] or membersText, mode: 'minutes'|'shares',
 *      corpCut (%), buyback (% of the price paid out, e.g. 90), roundTo (ISK) }
 */
async function lootSplit(o = {}) {
  const a = await appraise.appraise(String(o.loot || ''), o.hub || 'Jita');
  if (!a.rows.length) throw new Error('Paste the loot first (select it all in the hangar or container, Ctrl+C).');
  const basis = ['buy', 'sell', 'split'].includes(o.basis) ? o.basis : 'buy';
  const gross = basis === 'buy' ? a.totals.buy : basis === 'sell' ? a.totals.sell : a.totals.split;
  const payout = gross * Math.max(0, Math.min(100, Number(o.buyback ?? 100))) / 100;
  const corpCut = payout * Math.max(0, Math.min(100, Number(o.corpCut) || 0)) / 100;
  const pool = payout - corpCut;
  const members = (Array.isArray(o.members) && o.members.length ? o.members : parseMembers(o.membersText, o.mode)).filter(m => m.name && Number(m.weight) > 0);
  if (!members.length) throw new Error('Add the fleet members: one per line, with minutes or shares after the name, or load a tracked fleet.');
  const total = members.reduce((n, m) => n + Number(m.weight), 0);
  const round = Math.max(1, Number(o.roundTo) || 1);
  const shares = members.map(m => ({ name: m.name, weight: Number(m.weight), pct: m.weight / total * 100, isk: Math.floor(pool * m.weight / total / round) * round }))
    .sort((x, y) => y.isk - x.isk);
  const paid = shares.reduce((n, s) => n + s.isk, 0);
  return {
    hub: a.hub, basis, rows: a.rows.map(r => ({ typeId: r.typeId, name: r.name, qty: r.qty, unit: basis === 'buy' ? r.unitBuy : basis === 'sell' ? r.unitSell : (r.unitBuy + r.unitSell) / 2, volume: r.volume }))
      .map(r => ({ ...r, value: r.unit * r.qty })).sort((x, y) => y.value - x.value),
    unknown: a.unknown, gross, payout, corpCut, pool, shares, leftover: pool - paid, mode: o.mode || 'minutes', totalWeight: total, volume: a.totals.volume
  };
}

module.exports = { sellPlan, lootSplit, parseMembers, trackedFleets };
