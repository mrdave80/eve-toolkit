// Navigation: gate routes (with wormhole + Thera/Turnur shortcuts), capital jump
// planning and live universe status (sov campaigns, incursions, FW).
const sde = require('./sde');
const ws = require('./workspace');
const bridges = require('./bridges');
const { get, safe, ok, resolveNames } = require('./esi');

const LY = 9.4607e15;

function secOf(id) { const s = sde.system(id); return s ? s.security : -1; }
function secClass(id) {
  const s = sde.system(id);
  if (!s) return 'ns';
  if (s.regionId >= 11000000) return 'wh';
  const r = Math.round(s.security * 10) / 10;
  return r >= 0.5 ? 'hs' : r > 0 ? 'ls' : 'ns';
}

// ---------- EVE-Scout (Thera / Turnur) ----------

let scoutCache = { at: 0, list: [] };
async function theraConnections() {
  if (Date.now() - scoutCache.at < 10 * 60000) return scoutCache.list;
  try {
    const r = await fetch('https://api.eve-scout.com/v2/public/signatures', { headers: { 'User-Agent': 'EVE-Toolkit-Desktop' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(String(r.status));
    const data = await r.json();
    const list = (Array.isArray(data) ? data : []).filter(x => (x.signature_type || 'wormhole') === 'wormhole').map(x => ({
      hub: x.out_system_name || x.source_system_name || 'Thera', hubId: x.out_system_id || x.source_system_id,
      systemId: x.in_system_id || x.destination_system_id, system: x.in_system_name || x.destination_system_name,
      region: x.in_region_name || '', sig: x.in_signature || '', hubSig: x.out_signature || '', type: x.wh_type || '',
      size: x.max_ship_size || '', hours: x.remaining_hours ?? null, expires: x.expires_at || null, updated: x.updated_at || x.created_at || null
    })).filter(x => x.systemId && x.hubId);
    scoutCache = { at: Date.now(), list };
  } catch (e) { if (!scoutCache.list.length) throw new Error('EVE-Scout is unreachable: ' + e.message); }
  return scoutCache.list;
}

// ---------- Routes ----------

function extraEdges({ wormholes, thera, theraList, jumpBridges }) {
  const extra = new Map();
  const add = (a, b, kind, label) => {
    (extra.get(a) || extra.set(a, []).get(a)).push({ to: b, kind, label });
    (extra.get(b) || extra.set(b, []).get(b)).push({ to: a, kind, label });
  };
  if (wormholes) for (const m of ws.get().maps) for (const c of m.connections || []) {
    if (c.gate || c.mass === 'crit') continue;
    add(c.from, c.to, 'wormhole', `${c.type || 'WH'} (${m.name})`);
  }
  if (jumpBridges) for (const b of bridges.list()) add(b.a, b.b, 'bridge', `Ansiblex ${b.aName} » ${b.bName}`);
  if (thera && theraList) for (const t of theraList) add(t.hubId, t.systemId, 'thera', `${t.hub} ${t.type || ''} ${t.sig ? '· ' + t.sig : ''}`.trim());
  return extra;
}

async function route(fromName, toName, opts = {}) {
  const from = typeof fromName === 'number' ? fromName : sde.systemIdByName(fromName);
  const to = typeof toName === 'number' ? toName : sde.systemIdByName(toName);
  if (!from) throw new Error(`Unknown system "${fromName}".`);
  if (!to) throw new Error(`Unknown system "${toName}".`);
  const avoid = new Set((opts.avoid || []).map(n => typeof n === 'number' ? n : sde.systemIdByName(n)).filter(Boolean));
  // Avoid whole regions or constellations, a security band, or anywhere with recent ship kills
  const lc = a => new Set((a || []).map(x => String(x).trim().toLowerCase()).filter(Boolean));
  const avRegions = lc(opts.avoidRegions), avConsts = lc(opts.avoidConstellations), avSec = new Set((opts.avoidSec || []).map(String));
  let hot = null;
  const killMin = Math.max(0, Math.round(Number(opts.avoidKills) || 0));
  if (killMin) { const k = await safe(() => get('/universe/system_kills/')); hot = new Set(ok(k) ? k.filter(x => x.ship_kills + x.pod_kills >= killMin).map(x => x.system_id) : []); }
  const banned = new Map();
  const blocked = id => {
    if (avoid.has(id)) return true;
    if (!avRegions.size && !avConsts.size && !avSec.size && !hot) return false;
    if (banned.has(id)) return banned.get(id);
    const sy = sde.system(id);
    const b = !!sy && ((avRegions.size && avRegions.has(sy.region.toLowerCase())) || (avConsts.size && avConsts.has(sy.constellation.toLowerCase())) || (avSec.size && avSec.has(secClass(id))) || (hot && hot.has(id)));
    banned.set(id, b); return b;
  };
  const theraList = opts.thera ? await safe(() => theraConnections()) : null;
  const extra = extraEdges({ wormholes: opts.wormholes, thera: opts.thera, theraList: theraList && ok(theraList) ? theraList : null, jumpBridges: opts.bridges });
  const pref = opts.pref || 'shortest';
  const cost = id => {
    if (pref === 'shortest') return 1;
    const c = secClass(id);
    if (pref === 'safer') return c === 'hs' ? 1 : 50000;
    if (pref === 'hsonly') return c === 'hs' ? 1 : Infinity;   // never leaves high-sec
    if (pref === 'nonull') return c === 'ns' || c === 'wh' ? Infinity : c === 'hs' ? 1 : 3;
    return c === 'hs' ? 50000 : 1; // less secure
  };
  // Dijkstra with a simple binary heap
  const dist = new Map([[from, 0]]), prev = new Map();
  const heap = [[0, from]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop();
    if (u === to) break;
    if (d > (dist.get(u) ?? Infinity)) continue;
    const nexts = [...sde.gates(u).map(v => ({ to: v, kind: 'gate' })), ...(extra.get(u) || [])];
    for (const e of nexts) {
      if (e.to !== to && blocked(e.to)) continue;
      const nd = d + cost(e.to);
      if (nd === Infinity && e.to !== to) continue;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, { from: u, kind: e.kind, label: e.label }); push([nd, e.to]); }
    }
  }
  const avoiding = avRegions.size || avConsts.size || avSec.size || hot;
  if (!dist.has(to)) throw new Error(avoiding ? 'No route avoids everything on your avoid list. Take something off it and try again.' : pref === 'hsonly' ? 'There\u2019s no high-sec-only route there. Try Safer instead.' : pref === 'nonull' ? 'There\u2019s no route there without null-sec.' : 'No route found with these settings.');
  const path = [];
  for (let cur = to; cur !== undefined; cur = prev.has(cur) ? prev.get(cur).from : undefined) {
    const s = sde.system(cur);
    path.unshift({ id: cur, name: s.name, region: s.region, security: s.security, cls: secClass(cur), via: prev.has(cur) ? prev.get(cur).kind : null, viaLabel: prev.has(cur) ? prev.get(cur).label : null });
    if (cur === from) break;
  }
  // Activity for the route
  const kills = await safe(() => get('/universe/system_kills/'));
  const km = new Map(ok(kills) ? kills.map(k => [k.system_id, k]) : []);
  for (const p of path) { const k = km.get(p.id); p.kills = k ? k.ship_kills + k.pod_kills : 0; p.npc = k ? k.npc_kills : 0; }
  return {
    from: path[0], to: path[path.length - 1], jumps: path.length - 1, path,
    hs: path.filter(p => p.cls === 'hs').length, ls: path.filter(p => p.cls === 'ls').length, ns: path.filter(p => p.cls === 'ns').length,
    shortcuts: path.filter(p => p.via === 'wormhole' || p.via === 'thera' || p.via === 'bridge').length, bridgesUsed: path.filter(p => p.via === 'bridge').length,
    avoided: { regions: [...avRegions], constellations: [...avConsts], sec: [...avSec], kills: killMin, hot: hot ? hot.size : 0 }
  };
}

/** Gate jumps from one system to each of a list of systems (null when further than max). */
function jumpsFrom(fromId, targets, max = 40) {
  const want = new Set((targets || []).map(Number)); const out = {};
  for (const t of want) out[t] = null;
  const seen = new Map([[Number(fromId), 0]]); let frontier = [Number(fromId)]; let left = want.size;
  if (want.has(Number(fromId))) { out[fromId] = 0; left--; }
  for (let d = 1; d <= max && frontier.length && left > 0; d++) {
    const next = [];
    for (const u of frontier) for (const v of sde.gates(u)) {
      if (seen.has(v)) continue; seen.set(v, d); next.push(v);
      if (want.has(v)) { out[v] = d; left--; }
    }
    frontier = next;
  }
  return out;
}

// ---------- Jump planner ----------

const SHIPS = {
  'Carrier / Dreadnought / FAX': { base: 3.5, fatigue: 1 },
  'Supercarrier / Titan': { base: 3.0, fatigue: 1 },
  'Black Ops': { base: 4.0, fatigue: 1 },
  'Jump Freighter': { base: 5.0, fatigue: 0.1 },
  'Rorqual': { base: 5.0, fatigue: 0.1 },
  'Lancer Dreadnought': { base: 3.5, fatigue: 1 }
};
const distLy = (a, b) => { const p = sde.system(a).pos, q = sde.system(b).pos; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / LY; };

function cynoOk(id, ship) {
  const s = sde.system(id);
  if (!s || s.regionId >= 11000000) return false;       // no jumping in J-space
  if (s.regionId === 10000070) return false;           // Pochven
  const c = secClass(id);
  if (c === 'hs') return false;                         // no capital jumps into high-sec
  return true;
}

// ---------- Jump hulls, fuel and pilot skills ----------

const ISOTOPES = { 16274: 'Helium Isotopes', 17887: 'Oxygen Isotopes', 17888: 'Nitrogen Isotopes', 17889: 'Hydrogen Isotopes' };
const FATIGUE_LIGHT = /^(Jump Freighter|Capital Industrial Ship)$/i;   // 90% less fatigue from distance
let hullCache = null;
/** Every published ship with a jump drive, from the game data: range, isotope and fuel per light-year. */
function jumpHulls() {
  if (hullCache) return hullCache;
  const out = [];
  for (const t of sde.typesWhere(x => x.categoryId === 6 && x.published)) {
    const a = sde.fullAttrs(t.id); if (!a) return [];
    const v = k => { const x = a.find(y => y.key === k); return x ? x.value : null; };
    const range = v('jumpDriveRange'), fuelType = v('jumpDriveConsumptionType'), perLy = v('jumpDriveConsumptionAmount');
    if (!range || !perLy) continue;
    out.push({ id: t.id, name: t.name, group: t.group, range, fuelType: fuelType || null, fuel: ISOTOPES[fuelType] || ((sde.type(fuelType) || {}).name) || 'Isotopes', perLy,
      jf: /^Jump Freighter$/i.test(t.group), fatigue: FATIGUE_LIGHT.test(t.group) ? 0.1 : 1 });
  }
  const rank = h => h.jf ? 0 : /Black Ops/i.test(h.group) ? 2 : /Capital Industrial/i.test(h.group) ? 1 : 3;
  hullCache = out.sort((x, y) => rank(x) - rank(y) || x.group.localeCompare(y.group) || x.name.localeCompare(y.name));
  return hullCache;
}

/** A pilot's jump skills (by name, so ids don't matter) and the hull they're sitting in. */
async function pilotJumpInfo(charId) {
  const lv = { jdc: 0, jfc: 0, jf: 0 };
  const [sk, ship] = await Promise.all([safe(() => get(`/characters/${charId}/skills/`, charId)), safe(() => get(`/characters/${charId}/ship/`, charId))]);
  if (ok(sk)) {
    const want = { jdc: 'Jump Drive Calibration', jfc: 'Jump Fuel Conservation', jf: 'Jump Freighters' };
    for (const [k, n] of Object.entries(want)) { const id = sde.typeIdByName(n); const x = (sk.skills || []).find(y => y.skill_id === id); lv[k] = x ? x.active_skill_level : 0; }
  }
  return { ...lv, skillsKnown: ok(sk), shipTypeId: ok(ship) ? ship.ship_type_id : null };
}

let stationCount = null;
function dockable(id) {
  if (!stationCount) { try { stationCount = sde.stationsBySystem(); } catch { stationCount = new Map(); } }
  return stationCount.get(id) || 0;
}

/** Systems reachable by gate from a start, up to max gates, passing only through the allowed security (hs, or hs and ls). */
function gateReach(start, max, sec) {
  const out = new Map([[start, { gates: 0, prev: null }]]);
  if (!max) return out;
  const allowed = id => { const c = secClass(id); return c === 'hs' || (sec === 'hsls' && c === 'ls'); };
  let frontier = [start];
  for (let d = 1; d <= max && frontier.length; d++) {
    const next = [];
    for (const u of frontier) for (const v of sde.gates(u)) {
      if (out.has(v)) continue;
      // A system outside the allowed security can still be the first or last stop (where you jump from or to), but the gate route doesn't go on through it
      out.set(v, { gates: d, prev: u }); if (allowed(v)) next.push(v);
    }
    frontier = next;
  }
  return out;
}

const WEIGHTS = { fewest: { J: 1000, G: 25, LY: 1, dock: 120 }, balanced: { J: 100, G: 12, LY: 6, dock: 40 }, fuel: { J: 30, G: 4, LY: 40, dock: 25 } };

/**
 * Plan a jump route.
 * o: { ship (class name) or hullId, jdc, jfc, jf (skill levels), charId (use this pilot's skills and hull), avoid [names],
 *      mode 'fewest'|'balanced'|'fuel', dock 'prefer'|'only'|'any', gates (max gate jumps at each end, 0-15), gateSec 'hs'|'hsls', avoidKills }
 */
async function jumpPlan(fromName, toName, o = {}) {
  const from = typeof fromName === 'number' ? fromName : sde.systemIdByName(fromName), to = typeof toName === 'number' ? toName : sde.systemIdByName(toName);
  if (!from) throw new Error(`Unknown system "${fromName}".`);
  if (!to) throw new Error(`Unknown system "${toName}".`);
  // Skills and hull: the pilot's own when one is picked, else what was typed
  let jdc = Number(o.jdc ?? 5), jfc = Number(o.jfc ?? 4), jfs = Number(o.jf ?? 4), pilot = null;
  const hulls = jumpHulls();
  let hull = o.hullId ? hulls.find(h => h.id === Number(o.hullId)) : null;
  if (o.charId) {
    const p = await pilotJumpInfo(Number(o.charId));
    if (p.skillsKnown) { jdc = p.jdc; jfc = p.jfc; jfs = p.jf; }
    if (!hull && p.shipTypeId) hull = hulls.find(h => h.id === p.shipTypeId) || null;
    pilot = { skillsKnown: p.skillsKnown, inHull: p.shipTypeId ? (sde.type(p.shipTypeId) || {}).name : null };
  }
  const cls = SHIPS[o.ship] || null;
  if (!hull && !cls && hulls.length) hull = hulls.find(h => h.jf) || hulls[0];
  const base = hull ? hull.range : (cls || SHIPS['Carrier / Dreadnought / FAX']).base;
  const fatigueF = hull ? hull.fatigue : (cls || SHIPS['Carrier / Dreadnought / FAX']).fatigue;
  const range = base * (1 + 0.2 * jdc);
  const fuelMult = (1 - 0.1 * jfc) * (hull && hull.jf ? 1 - 0.1 * jfs : 1);
  const fuelFor = ly => hull ? Math.ceil(hull.perLy * ly * fuelMult) : 0;

  const W = WEIGHTS[o.mode] || WEIGHTS.balanced;
  const dockMode = ['prefer', 'only', 'any'].includes(o.dock) ? o.dock : 'prefer';
  const maxGates = Math.max(0, Math.min(15, Math.round(Number(o.gates) || 0)));
  const av = new Set((o.avoid || []).map(n => typeof n === 'number' ? n : sde.systemIdByName(n)).filter(Boolean));
  let kills = new Map();
  const k = await safe(() => get('/universe/system_kills/'));
  if (ok(k)) kills = new Map(k.map(x => [x.system_id, x.ship_kills + x.pod_kills]));
  const killMin = Math.max(0, Number(o.avoidKills) || 0);
  if (killMin) for (const [id, n] of kills) if (n >= killMin && id !== from && id !== to) av.add(id);

  const starts = gateReach(from, maxGates, o.gateSec);
  const ends = gateReach(to, maxGates, o.gateSec);
  for (const id of av) { if (id !== from) starts.delete(id); if (id !== to) ends.delete(id); }
  const targets = new Map([...ends].filter(([id]) => cynoOk(id)).map(([id, e]) => [id, e.gates]));
  if (!targets.size) throw new Error(`${sde.system(to).name} can't be jumped into (high-sec, J-space or Pochven)${maxGates ? `, and there's no low-sec within ${maxGates} gates to jump to` : '. Allow a few gates at the end to jump to low-sec nearby'}.`);

  // Nodes: every cyno-able system plus the gate starts
  const ids = [...new Set([...Object.keys(sde.allSystems()).map(Number).filter(id => cynoOk(id) && !av.has(id)), ...starts.keys()])];
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length, X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  ids.forEach((id, i) => { const p = sde.system(id).pos; X[i] = p[0] / LY; Y[i] = p[1] / LY; Z[i] = p[2] / LY; });
  const canLand = ids.map(id => cynoOk(id) && !av.has(id));
  const dock = ids.map(id => dockable(id) > 0);
  const isTarget = ids.map(id => targets.has(id));
  const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const heap = [];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (const [id, st] of starts) { const i = idx.get(id); if (i === undefined) continue; cost[i] = st.gates * W.G; push([cost[i], i]); }
  const R2 = range * range;
  let best = Infinity, bestEnd = -1;
  const pen = i => (dockMode !== 'any' && !dock[i] ? W.dock : 0);
  while (heap.length) {
    const [c, u] = pop();
    if (done[u] || c > cost[u]) continue;
    done[u] = 1;
    if (c >= best) break;
    if (isTarget[u] && prev[u] !== -1) {
      const total = c - pen(u) + targets.get(ids[u]) * W.G;
      if (total < best) { best = total; bestEnd = u; }
    }
    for (let v = 0; v < n; v++) {
      if (done[v] || !canLand[v]) continue;
      const dx = X[u] - X[v], dy = Y[u] - Y[v], dz = Z[u] - Z[v], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > R2 || d2 === 0) continue;
      if (dockMode === 'only' && !dock[v] && !isTarget[v]) continue;
      const nc = c + W.J + Math.sqrt(d2) * W.LY + pen(v);
      if (nc < cost[v]) { cost[v] = nc; prev[v] = u; push([nc, v]); }
    }
  }
  if (bestEnd < 0) throw new Error(`Out of range: no chain of jumps within ${range.toFixed(2)} LY reaches ${sde.system(to).name}${dockMode === 'only' ? ' through systems with a station. Try allowing stops without one' : ''}${maxGates ? '' : '. Allowing a few gates at either end may help'}.`);

  // Build the legs: gates out, jumps, gates in
  const chain = []; for (let i = bestEnd; i !== -1; i = prev[i]) chain.unshift(ids[i]);
  const gatePath = (reach, endId) => { const p = []; for (let c = endId; c !== null && c !== undefined; c = (reach.get(c) || {}).prev) p.unshift(c); return p; };
  const sys = id => sde.system(id);
  const legInfo = id => { const s = sys(id); return { toId: id, to: s.name, security: s.security, region: s.region, stations: dockable(id), kills: kills.get(id) || 0 }; };
  const legs = [];
  const out1 = gatePath(starts, chain[0]);
  for (let i = 1; i < out1.length; i++) legs.push({ kind: 'gate', from: sys(out1[i - 1]).name, ...legInfo(out1[i]) });
  let fatigue = 0, wait = 0, fuel = 0, totalLy = 0, jumps = 0, undock = 0;
  for (let i = 1; i < chain.length; i++) {
    const d = distLy(chain[i - 1], chain[i]); const eff = d * fatigueF;
    const reactivation = Math.max(1 + eff, fatigue / 10);
    fatigue = Math.min(300, Math.max(fatigue, 10) * (1 + eff));
    if (jumps) wait += reactivation;
    const f = fuelFor(d); fuel += f; totalLy += d; jumps++;
    const info = legInfo(chain[i]);
    const last = i === chain.length - 1;
    if (!last && !info.stations) undock++;
    legs.push({ kind: 'jump', from: sys(chain[i - 1]).name, ...info, ly: d, fuel: f, reactivationMin: reactivation, fatigueMin: fatigue, midpoint: !last });
  }
  const back = gatePath(ends, chain[chain.length - 1]).reverse();   // target … destination
  for (let i = 1; i < back.length; i++) legs.push({ kind: 'gate', from: sys(back[i - 1]).name, ...legInfo(back[i]) });
  const gates = legs.filter(l => l.kind === 'gate').length;

  let price = null;
  if (hull && hull.fuelType) { try { const pr = await require('./market').prices([hull.fuelType], 'Jita'); const p = pr[hull.fuelType] || {}; price = p.sell || p.avg || null; } catch {} }
  const isoVol = hull && hull.fuelType ? ((sde.type(hull.fuelType) || {}).volume || 0.03) : 0;
  return {
    ship: hull ? hull.name : o.ship, hullId: hull ? hull.id : null, group: hull ? hull.group : null, jdc, jfc, jf: jfs, pilot, range, mode: o.mode || 'balanced', dock: dockMode, maxGates,
    from: sys(from).name, to: sys(to).name, jumps, gates, legs, totalLy, finalFatigueMin: fatigue, waitMin: wait, undockedStops: undock,
    fuel: hull ? { typeId: hull.fuelType, name: hull.fuel, total: fuel, perLyBase: hull.perLy, mult: fuelMult, price, cost: price ? price * fuel : null, volume: fuel * isoVol, roundTrip: fuel * 2 } : null,
    waypoints: [...(out1.length > 1 ? [out1[out1.length - 1]] : []), ...chain.slice(1), ...(back.length > 1 ? [back[back.length - 1]] : [])],
    cynos: chain.slice(1).map(id => sys(id).name),
    ships: Object.keys(SHIPS)
  };
}

/** The same route without gates, to show what the gates saved. */
async function jumpCompare(fromName, toName, o = {}) {
  const main = await jumpPlan(fromName, toName, o);
  if (main.maxGates && main.gates) {
    try { const plain = await jumpPlan(fromName, toName, { ...o, gates: 0 }); main.withoutGates = { jumps: plain.jumps, fuel: plain.fuel ? plain.fuel.total : null, ly: plain.totalLy }; }
    catch (e) { main.withoutGates = { error: e.message }; }
  }
  return main;
}

function systemsInRange(name, ly) {
  const id = sde.systemIdByName(name);
  if (!id) throw new Error(`Unknown system "${name}".`);
  const p = sde.system(id).pos;
  return Object.keys(sde.allSystems()).map(Number).filter(x => x !== id && cynoOk(x)).map(x => ({ id: x, ly: (() => { const q = sde.system(x).pos; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / LY; })() }))
    .filter(x => x.ly <= ly).sort((a, b) => a.ly - b.ly).map(x => ({ ...x, name: sde.system(x.id).name, region: sde.system(x.id).region, security: sde.system(x.id).security }));
}

// ---------- Universe status ----------

async function universe() {
  const [camp, inc, fw, thera] = await Promise.all([
    safe(() => get('/sovereignty/campaigns/')), safe(() => get('/incursions/')), safe(() => get('/fw/systems/')), safe(() => theraConnections())
  ]);
  const ids = new Set();
  if (ok(camp)) camp.forEach(c => { ids.add(c.defender_id); });
  if (ok(fw)) fw.forEach(f => { ids.add(f.owner_faction_id); ids.add(f.occupier_faction_id); });
  if (ok(inc)) inc.forEach(i => ids.add(i.faction_id));
  const names = await resolveNames([...ids].filter(Boolean));
  const sysName = id => { const s = sde.ready() ? sde.system(id) : null; return s ? s.name : `System ${id}`; };
  const regionOf = id => { const s = sde.ready() ? sde.system(id) : null; return s ? s.region : ''; };
  const EV = { tcu_defense: 'TCU', ihub_defense: 'Infrastructure Hub', station_defense: 'Station', station_freeport: 'Freeport' };
  return {
    campaigns: ok(camp) ? camp.map(c => ({ system: sysName(c.solar_system_id), region: regionOf(c.solar_system_id), type: EV[c.event_type] || c.event_type, start: c.start_time, defender: names[c.defender_id], defenderScore: c.defender_score, attackersScore: c.attackers_score }))
      .sort((a, b) => a.start.localeCompare(b.start)) : [],
    incursions: ok(inc) ? inc.map(i => ({ state: i.state, staging: sysName(i.staging_solar_system_id), region: regionOf(i.staging_solar_system_id), systems: i.infested_solar_systems.length, influence: i.influence, boss: i.has_boss, type: i.type, faction: names[i.faction_id] })) : [],
    fw: ok(fw) ? fw.map(f => ({ system: sysName(f.solar_system_id), region: regionOf(f.solar_system_id), owner: names[f.owner_faction_id], occupier: names[f.occupier_faction_id], contested: f.contested, vp: f.victory_points, threshold: f.victory_points_threshold, pct: f.victory_points_threshold ? f.victory_points / f.victory_points_threshold : 0 }))
      .sort((a, b) => b.pct - a.pct) : [],
    thera: ok(thera) ? thera : [], theraError: ok(thera) ? null : thera.__error
  };
}

module.exports = { route, jumpsFrom, jumpPlan, jumpCompare, jumpHulls, pilotJumpInfo, systemsInRange, universe, theraConnections, SHIPS, secClass };
