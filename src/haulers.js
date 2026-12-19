'use strict';
/* Hauler and jump freighter tools:
   - Hauling loop: buy at one trade hub, sell at the next, round the loop, within your cargo and wallet.
   - JF courier pricer: what to charge for a jump freighter contract, from the fuel and the risk, and public
     courier contracts that fit your jump route.
   - Cyno helper: which of your pilots can light a cyno at each stop of a jump route.
   - Blue loot: rally points, and the nearest NPC buy orders for Sleeper loot from a system. */
const sde = require('./sde');
const store = require('./store');
const market = require('./market');
const nav = require('./nav');
const esi = require('./esi');
const { get, getAllPages, safe, ok } = esi;

const HUB_NAMES = Object.keys(market.HUBS);

// ---------- Hauling loop ----------

/**
 * o: { hubs: ['Jita','Amarr',...] in order (the loop returns to the first), items: [names] (empty: the watch list),
 *      cargo (m³), capital (ISK), salesTax, brokerFee (%), sell: 'instant'|'order', pref: route preference }
 */
async function loop(o = {}) {
  const hubs = (o.hubs || []).filter(h => market.HUBS[h]);
  if (hubs.length < 2) throw new Error('Pick at least two hubs for the loop.');
  const names = (o.items && o.items.length ? o.items : require('./tradetools').WATCHLIST);
  const ids = [...new Set(names.map(n => typeof n === 'number' ? n : sde.typeIdByName(String(n).trim())).filter(Boolean))];
  if (!ids.length) throw new Error('None of those items were recognised.');
  const cargo = Math.max(1, Number(o.cargo) || 60000), capital = Math.max(1, Number(o.capital) || 1e9);
  const pctOr = (v, d) => (v === undefined || v === null || v === '' || !isFinite(Number(v)) ? d : Number(v));
  const tax = pctOr(o.salesTax, 3.375) / 100, broker = pctOr(o.brokerFee, 1.5) / 100;
  const instant = o.sell !== 'order';
  const book = {};
  for (const h of hubs) book[h] = await market.prices(ids, h);
  const legs = [];
  let profit = 0, jumps = 0, risk = 0;
  for (let i = 0; i < hubs.length; i++) {
    const a = hubs[i], b = hubs[(i + 1) % hubs.length];
    const cands = ids.map(id => {
      const pa = book[a][id] || {}, pb = book[b][id] || {}, t = sde.type(id) || {};
      const cost = pa.sell; const sale = instant ? pb.buy : pb.sell && pb.sell - 0.01;
      if (!cost || !sale || !t.volume) return null;
      const unit = sale * (1 - tax - (instant ? 0 : broker)) - cost;
      if (unit <= 0) return null;
      // How many the market can take: the sell volume at A and the buy depth at B (instant), capped for listing
      const avail = Math.min(pa.sellVolume || 0, instant ? (pb.buyVolume || 0) : Math.max(1, Math.round((pb.sellVolume || 0) * 0.1)));
      return { typeId: id, name: t.name, volume: t.volume, cost, sale, unit, perM3: unit / t.volume, margin: unit / cost, avail };
    }).filter(Boolean).sort((x, y) => y.perM3 - x.perM3);
    // Fill the hold by ISK per m³, within the wallet
    let room = cargo, cash = capital; const pick = [];
    for (const c of cands) {
      if (room <= 0 || cash <= 0) break;
      const qty = Math.floor(Math.min(c.avail || 0, room / c.volume, cash / c.cost));
      if (qty < 1) continue;
      pick.push({ ...c, qty, spend: qty * c.cost, gain: qty * c.unit, m3: qty * c.volume });
      room -= qty * c.volume; cash -= qty * c.cost;
    }
    let route = null;
    try { route = await nav.route(market.HUBS[a].system, market.HUBS[b].system, { pref: o.pref || 'safer' }); } catch {}
    const legProfit = pick.reduce((n, p) => n + p.gain, 0);
    const cargoValue = pick.reduce((n, p) => n + p.spend, 0);
    profit += legProfit; jumps += route ? route.jumps : 0;
    if (route) risk = Math.max(risk, route.ls + route.ns);
    legs.push({ from: a, to: b, jumps: route ? route.jumps : null, lowsec: route ? route.ls + route.ns : null, hot: route ? route.path.filter(p => p.kills >= 5).map(p => p.name) : [],
      items: pick, profit: legProfit, spend: cargoValue, m3: pick.reduce((n, p) => n + p.m3, 0), alternatives: cands.slice(pick.length, pick.length + 5) });
  }
  return { hubs, legs, profit, jumps, perJump: jumps ? profit / jumps : null, cargo, capital, sell: instant ? 'instant' : 'order', items: ids.length, leavesHighsec: risk > 0 };
}

// ---------- Jump freighter courier pricing ----------

/**
 * Price a JF courier: the fuel there and back, a fee per jump for your time, and a share of the collateral for the risk.
 * o: jump options (as nav.jumpPlan) plus { m3, collateral, perJump (ISK), riskPct (% of collateral), returnEmpty (bool), margin (%) }
 */
async function courierPrice(from, to, o = {}) {
  const plan = await nav.jumpPlan(from, to, o);
  const fuelCost = plan.fuel && plan.fuel.price ? plan.fuel.price * plan.fuel.total : 0;
  const trips = o.returnEmpty === false ? 1 : 2;
  const perJump = Number(o.perJump ?? 5e6), riskPct = Number(o.riskPct ?? 1) / 100, margin = Number(o.margin ?? 10) / 100;
  const m3 = Math.max(0, Number(o.m3) || 0), collateral = Math.max(0, Number(o.collateral) || 0);
  const fuel = fuelCost * trips, time = perJump * (plan.jumps * trips + plan.gates * 0.1), risk = collateral * riskPct;
  const base = fuel + time + risk;
  const reward = Math.ceil(base * (1 + margin) / 100000) * 100000;
  return { plan, m3, collateral, trips, fuel, time, risk, reward, perM3: m3 ? reward / m3 : null, margin: margin * 100, perJump, riskPct: riskPct * 100 };
}

/** Public courier contracts whose pickup is near the start of a jump route and drop-off near its end. */
async function couriersOnRoute(from, to, o = {}) {
  const fromId = typeof from === 'number' ? from : sde.systemIdByName(from), toId = typeof to === 'number' ? to : sde.systemIdByName(to);
  if (!fromId || !toId) throw new Error('Unknown system.');
  const near = Math.max(0, Math.min(10, Number(o.near ?? 3)));
  const regions = [...new Set([sde.system(fromId).regionId, sde.system(toId).regionId])];
  const couriers = require('./couriers');
  const distFrom = gateDist(fromId, near), distTo = gateDist(toId, near);
  const all = [];
  for (const r of regions) { const list = await safe(() => getAllPages(`/contracts/public/${r}/`, null, 10)); if (ok(list)) for (const c of list) if (c.type === 'courier' && Date.parse(c.date_expired) > Date.now()) all.push(c); }
  const maxM3 = Number(o.maxM3) || 370000;
  const pre = all.filter(c => c.volume <= maxM3);
  const ids = [...new Set(pre.flatMap(c => [c.start_location_id, c.end_location_id]))];
  for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(couriers.locate));
  const rows = [];
  for (const c of pre) {
    const a = await couriers.locate(c.start_location_id), b = await couriers.locate(c.end_location_id);
    if (!a || !b) continue;
    const pa = distFrom.get(a.systemId), pb = distTo.get(b.systemId);
    if (pa === undefined || pb === undefined) continue;
    rows.push({ id: c.contract_id, reward: c.reward || 0, collateral: c.collateral || 0, volume: c.volume, days: c.days_to_complete, expires: c.date_expired,
      from: { name: a.name, system: sde.system(a.systemId).name, gates: pa }, to: { name: b.name, system: sde.system(b.systemId).name, gates: pb },
      perM3: c.volume ? c.reward / c.volume : null, structure: !!b.structure });
  }
  rows.sort((x, y) => y.reward - x.reward);
  return { rows: rows.slice(0, 100), scanned: all.length, near };
}
function gateDist(from, max) {
  const d = new Map([[from, 0]]); let f = [from];
  for (let i = 1; i <= max && f.length; i++) { const n = []; for (const u of f) for (const v of sde.gates(u)) if (!d.has(v)) { d.set(v, i); n.push(v); } f = n; }
  return d;
}

// ---------- Cyno helper ----------

const CYNO_GEN = 'Cynosural Field Generator I', OZONE = 'Liquid Ozone';
// Lighting a normal cyno takes Cynosural Field Theory, a generator fitted or in the hangar, and Liquid Ozone in the hold.

/** For each stop of a jump route: your pilots there, or how far away, and whether they have the skill, a generator and ozone. */
async function cynoCheck(systemIds) {
  const stops = (systemIds || []).map(Number).filter(Boolean);
  const chars = (store.get().characters || []).filter(c => !c.needsReauth);
  const cft = sde.typeIdByName('Cynosural Field Theory'), gen = sde.typeIdByName(CYNO_GEN), oz = sde.typeIdByName(OZONE);
  let rows = [];
  try { rows = (await require('./assetfinder').load(false)).rows; } catch {}
  const pilots = [];
  for (const c of chars) {
    const [sk, loc] = await Promise.all([safe(() => get(`/characters/${c.id}/skills/`, c.id)), safe(() => get(`/characters/${c.id}/location/`, c.id))]);
    const lvl = ok(sk) ? (((sk.skills || []).find(s => s.skill_id === cft) || {}).active_skill_level || 0) : null;
    const mine = rows.filter(r => r.charId === c.id);
    const bySys = new Map();
    for (const r of mine) if (r.systemId && (r.typeId === gen || r.typeId === oz)) {
      const x = bySys.get(r.systemId) || { gen: 0, ozone: 0 };
      if (r.typeId === gen) x.gen += r.qty; else x.ozone += r.qty;
      bySys.set(r.systemId, x);
    }
    pilots.push({ id: c.id, name: c.name, cft: lvl, systemId: ok(loc) ? loc.solar_system_id : null, kit: bySys });
  }
  const out = stops.map(id => {
    const s = sde.system(id) || {};
    const d = gateDist(id, 15);
    const cands = pilots.map(p => {
      const kit = p.kit.get(id) || { gen: 0, ozone: 0 };
      const away = p.systemId ? d.get(p.systemId) ?? null : null;
      return { name: p.name, id: p.id, cft: p.cft, here: p.systemId === id, away, gen: kit.gen, ozone: kit.ozone,
        ready: p.systemId === id && p.cft > 0 && kit.gen > 0 && kit.ozone > 0 };
    }).filter(p => p.cft > 0 && (p.here || (p.away !== null && p.away <= 15) || p.gen || p.ozone)).sort((a, b) => (b.ready - a.ready) || ((a.away ?? 99) - (b.away ?? 99)));
    return { systemId: id, system: s.name, security: s.security, region: s.region, pilots: cands, covered: cands.some(p => p.ready) };
  });
  return { stops: out, assetsRead: rows.length > 0, trained: pilots.filter(p => p.cft > 0).length, pilots: pilots.length };
}

// ---------- Rally points and blue loot ----------

// Sleeper loot sells to NPC buy orders at fixed prices. Names as on the market.
const BLUE_LOOT = ['Neural Network Analyzer', 'Sleeper Data Library', 'Ancient Coordinates Database', 'Sleeper Drone AI Nexus'];

function rallyPoints() { const s = store.get().settings; return Array.isArray(s.rallyPoints) ? s.rallyPoints : []; }
function setRally(name, system, note) {
  const id = sde.systemIdByName(system); if (!id) throw new Error(`Unknown system "${system}".`);
  const s = store.get().settings; s.rallyPoints = rallyPoints().filter(r => r.name !== name);
  s.rallyPoints.push({ name: String(name || sde.system(id).name).slice(0, 40), systemId: id, system: sde.system(id).name, note: String(note || '').slice(0, 120) });
  store.save(); return s.rallyPoints;
}
function removeRally(name) { const s = store.get().settings; s.rallyPoints = rallyPoints().filter(r => r.name !== name); store.save(); return s.rallyPoints; }

/** The nearest stations with NPC buy orders for blue loot, from a system, with the route. o: { pref, maxJumps, loot (paste) } */
async function blueLoot(from, o = {}) {
  const fromId = typeof from === 'number' ? from : sde.systemIdByName(from);
  if (!fromId) throw new Error(`Unknown system "${from}".`);
  const ids = BLUE_LOOT.map(n => sde.typeIdByName(n)).filter(Boolean);
  const maxJ = Math.max(3, Math.min(40, Number(o.maxJumps) || 20));
  const dist = gateDist(fromId, maxJ);
  const regions = [...new Set([...dist.keys()].map(id => sde.system(id)).filter(Boolean).map(s => s.regionId))].filter(r => r < 11000000).slice(0, 8);
  const at = new Map();   // stationId -> { typeId: price }
  for (const r of regions) for (const t of ids) {
    const list = await safe(() => getAllPages(`/markets/${r}/orders/?order_type=buy&type_id=${t}`, null, 5));
    if (!ok(list)) continue;
    for (const ord of list) {
      if (!ord.system_id || !dist.has(ord.system_id) || ord.location_id >= 1e12) continue;   // NPC stations only
      const x = at.get(ord.location_id) || { systemId: ord.system_id, prices: {} };
      x.prices[t] = Math.max(x.prices[t] || 0, ord.price);
      at.set(ord.location_id, x);
    }
  }
  // Your loot, if pasted
  let loot = [];
  if (o.loot) loot = require('./appraise').parseItems(o.loot).items.filter(i => ids.includes(i.typeId));
  const names = await esi.resolveNames([...at.keys()]).catch(() => ({}));
  const rows = [...at.entries()].map(([sid, x]) => {
    const s = sde.system(x.systemId);
    const value = loot.reduce((n, i) => n + (x.prices[i.typeId] || 0) * i.qty, 0);
    return { stationId: sid, station: names[sid] || 'Station ' + sid, systemId: x.systemId, system: s.name, security: s.security, region: s.region, jumps: dist.get(x.systemId), buys: Object.keys(x.prices).length, prices: x.prices, value };
  }).sort((a, b) => (b.buys - a.buys) || (a.jumps - b.jumps)).filter(r => r.buys > 0);
  const best = rows.slice().sort((a, b) => a.jumps - b.jumps || b.buys - a.buys).slice(0, 15);
  let route = null;
  if (best[0]) { try { route = await nav.route(fromId, best[0].systemId, { pref: o.pref || 'safer' }); } catch {} }
  return { from: sde.system(fromId).name, types: ids.map(id => ({ typeId: id, name: (sde.type(id) || {}).name })), stations: best, route, loot: loot.map(i => ({ ...i, name: (sde.type(i.typeId) || {}).name })), regions: regions.length };
}

module.exports = { loop, courierPrice, couriersOnRoute, cynoCheck, rallyPoints, setRally, removeRally, blueLoot, BLUE_LOOT, HUB_NAMES };
