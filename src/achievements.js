'use strict';
/* Exploration achievements: progress from the visited-systems log, and a tour planner that routes a pilot
 * through the systems they still need, nearest first, keeping to the security they choose.
 * The empire tours cover every system in that empire's regions (the same regions the community trackers use). */

const sde = require('./sde');
const visits = require('./visits');

const EMPIRES = [
  { key: 'amarr', name: 'Blessed Pilgrim', empire: 'Amarr Empire', corp: 500003, regions: ['Domain', 'Tash-Murkon', 'Kador', 'Kor-Azor', 'Khanid', 'Aridia', 'Devoid', 'The Bleak Lands'] },
  { key: 'caldari', name: 'State Surveyor', empire: 'Caldari State', corp: 500001, regions: ['The Forge', 'Lonetrek', 'The Citadel', 'Black Rise'] },
  { key: 'gallente', name: 'Federal Cartographer', empire: 'Gallente Federation', corp: 500004, regions: ['Sinq Laison', 'Essence', 'Everyshore', 'Placid', 'Verge Vendor', 'Solitude'] },
  { key: 'minmatar', name: 'Tribal Trailblazer', empire: 'Minmatar Republic', corp: 500002, regions: ['Metropolis', 'Heimatar', 'Molden Heath', 'Derelik'] }
];

const secClass = id => { const s = sde.system(id); if (!s) return 'ns'; if (s.regionId >= 11000000) return 'wh'; const r = Math.round(s.security * 10) / 10; return r >= 0.5 ? 'hs' : r > 0 ? 'ls' : 'ns'; };

let regionCache = null;
function systemsByRegion() {
  if (regionCache && regionCache.build === sde.info().build) return regionCache.map;
  const map = new Map();
  for (const id of Object.keys(sde.allSystems())) {
    const s = sde.system(Number(id)); if (!s) continue;
    if (!map.has(s.region)) map.set(s.region, []);
    map.get(s.region).push(Number(id));
  }
  regionCache = { build: sde.info().build, map };
  return map;
}
function empireSystems(key) {
  const e = EMPIRES.find(x => x.key === key); if (!e) throw new Error('Unknown achievement.');
  const by = systemsByRegion();
  return e.regions.flatMap(r => by.get(r) || []);
}

/** Every achievement with progress for one pilot (name) or all pilots together ('*'). */
function progress(who = '*') {
  if (!sde.ready()) throw new Error('Download the game data first (Settings → Game data).');
  const seen = visited(who);
  const by = systemsByRegion();
  const empires = EMPIRES.map(e => {
    const regions = e.regions.map(r => { const ids = by.get(r) || []; const done = ids.filter(id => seen.has(id)).length; return { region: r, total: ids.length, done }; });
    const total = regions.reduce((n, r) => n + r.total, 0), done = regions.reduce((n, r) => n + r.done, 0);
    const ids = empireSystems(e.key);
    const left = ids.filter(id => !seen.has(id));
    return { key: e.key, name: e.name, empire: e.empire, corp: e.corp, kind: 'empire', total, done, regions,
      left: left.length, leftBySec: { hs: left.filter(id => secClass(id) === 'hs').length, ls: left.filter(id => secClass(id) === 'ls').length, ns: left.filter(id => secClass(id) === 'ns').length } };
  });
  const all = { key: 'all4', name: 'All four empires', kind: 'combined', total: empires.reduce((n, e) => n + e.total, 0), done: empires.reduce((n, e) => n + e.done, 0) };
  const lm = landmarkList(seen);
  const yulai = sde.systemIdByName('Yulai');
  const others = [
    { key: 'stellar', name: 'Stellar Explorations', kind: 'count', what: 'Enter 30 different solar systems', total: 30, done: Math.min(30, seen.size) },
    { key: 'yulai', name: 'Home of High-Sec', kind: 'system', what: 'Enter the Yulai system', total: 1, done: yulai && seen.has(yulai) ? 1 : 0, systemId: yulai || null },
    { key: 'landmarks', name: 'Historic Wanderer', kind: 'landmarks', what: 'Visit 20 landmark sites', total: 20, done: Math.min(20, lm.filter(l => l.visited).length), landmarks: lm }
  ];
  return { who, systems: seen.size, empires, all, others, scan: visits.status(), pilots: visits.pilots(), landmarksKnown: sde.hasLandmarks() };
}
function visited(who) { return visits.visited(who); }

/** Landmarks with the system they're in, and whether that system has been visited. */
function landmarkList(seen) {
  if (!sde.hasLandmarks()) return [];
  return sde.landmarks().filter(l => l.systemId).map(l => ({ ...l, visited: seen.has(l.systemId), cls: secClass(l.systemId) })).sort((a, b) => a.region === b.region ? a.name.localeCompare(b.name) : String(a.region).localeCompare(String(b.region)));
}

/** Systems still needed for an achievement, by its key. */
function targetsFor(key, who) {
  const seen = visited(who);
  if (EMPIRES.some(e => e.key === key)) return empireSystems(key).filter(id => !seen.has(id));
  if (key === 'all4') return EMPIRES.flatMap(e => empireSystems(e.key)).filter(id => !seen.has(id));
  if (key === 'landmarks') return [...new Set(landmarkList(seen).filter(l => !l.visited).map(l => l.systemId))];
  if (key === 'yulai') { const y = sde.systemIdByName('Yulai'); return y && !seen.has(y) ? [y] : []; }
  if (key === 'stellar') return [];
  throw new Error('Unknown achievement.');
}

const ALLOWED = { hs: c => c === 'hs', hsls: c => c === 'hs' || c === 'ls', any: c => c !== 'wh' };

/**
 * Plan a tour from a system through the targets, nearest first. Travel stays inside the allowed security
 * (hs: high-sec only; hsls: no null; any). Systems passed on the way count too. Returns legs and stops.
 * limit: how many stops to plan (the rest is left for later).
 */
function planTour({ from, key, who = '*', sec = 'hs', limit = 400, avoid = [] }) {
  if (!sde.ready()) throw new Error('Download the game data first (Settings → Game data).');
  const start = typeof from === 'number' ? from : sde.systemIdByName(String(from || ''));
  if (!start || !sde.system(start)) throw new Error('Pick where to start from.');
  const ok = ALLOWED[sec] || ALLOWED.hs;
  const avoidSet = new Set(avoid.map(a => typeof a === 'number' ? a : sde.systemIdByName(a)).filter(Boolean));
  const passable = id => ok(secClass(id)) && !avoidSet.has(id);
  const all = targetsFor(key, who);
  const targets = new Set(all.filter(passable));
  const skipped = all.filter(id => !passable(id));
  const legs = []; let cur = start, jumps = 0;
  const done = new Set();
  if (targets.has(cur)) { targets.delete(cur); done.add(cur); }
  while (targets.size && legs.length < limit) {
    // Breadth-first search to the nearest target, through allowed systems only.
    const prev = new Map([[cur, null]]); let q = [cur], hit = null;
    while (q.length && !hit) {
      const next = [];
      for (const u of q) {
        for (const v of sde.gates(u)) {
          if (prev.has(v) || !passable(v)) continue;
          prev.set(v, u);
          if (targets.has(v)) { hit = v; break; }
          next.push(v);
        }
        if (hit) break;
      }
      q = next;
    }
    if (!hit) break;  // the rest can't be reached inside these limits
    const pathIds = []; for (let x = hit; x !== null; x = prev.get(x)) pathIds.unshift(x);
    const via = pathIds.slice(1, -1).filter(id => targets.has(id));
    for (const id of pathIds) if (targets.delete(id)) done.add(id);
    const s = sde.system(hit);
    legs.push({ to: hit, name: s.name, region: s.region, security: s.security, jumps: pathIds.length - 1, alsoVisits: via.map(id => sde.system(id).name), path: pathIds.slice(1) });
    jumps += pathIds.length - 1; cur = hit;
  }
  const unreachable = [...targets];
  return {
    from: { id: start, name: sde.system(start).name }, key, sec, legs, jumps, covered: done.size,
    remaining: unreachable.length, unreachable: unreachable.slice(0, 50).map(id => sde.system(id).name),
    skipped: skipped.length, skippedSample: skipped.slice(0, 20).map(id => { const s = sde.system(id); return `${s.name} (${s.security.toFixed(1)})`; }),
    totalLeft: all.length
  };
}

module.exports = { progress, planTour, targetsFor, EMPIRES, empireSystems };
