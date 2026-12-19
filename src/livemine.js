'use strict';
/* Live mining from EVE's game logs: what each pilot mines while you watch, as m³/h and ISK/h, by ore,
   with residue (crystal waste) counted separately. Reads only new lines, every few seconds while it's on. */
const fs = require('fs');
const path = require('path');
const sde = require('./sde');
const market = require('./market');

const LINE = /^\[\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s*\]\s*\(mining\)\s*(.*)$/;
let on = false, startedAt = 0, hub = 'Jita', basis = 'buy';
const offsets = new Map(), meta = new Map();
const pilots = new Map();     // name -> { started, events: [{at, typeId, units, m3}], residue: {typeId: units} }
let prices = {}, pricedAt = 0;

/** One game log line to { at, units, ore, residue } or null. */
function parseLine(line) {
  const m = LINE.exec(String(line).trim()); if (!m) return null;
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const body = m[7].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  let x;
  if (/residue/i.test(body) && (x = /(\d[\d,.\s]*?)\s+units?\b(?:\s+of\s+(.+?))?\s+(?:were\s+|was\s+)?(?:depleted|wasted|lost)\b/i.exec(body)))
    return { at, units: num(x[1]), ore: x[2] ? x[2].trim() : null, residue: true };
  if ((x = /(?:mined|harvested|extracted|collected)\s+(?:an additional\s+)?(\d[\d,.\s]*)\s+units?\s+of\s+(.+?)(?:\s+(?:from|into)\b.*)?[.!]?$/i.exec(body))) return { at, units: num(x[1]), ore: x[2].replace(/[.!]$/, '').trim(), residue: false };
  return null;
}
const num = s => Number(String(s).replace(/[,.\s](?=\d{3}\b)/g, '').replace(/[,\s]/g, '')) || 0;

function start(opts = {}) {
  on = true; startedAt = Date.now();
  if (opts.hub && market.HUBS[opts.hub]) hub = opts.hub;
  if (['buy', 'sell'].includes(opts.basis)) basis = opts.basis;
  offsets.clear(); pilots.clear();
  return snapshot();
}
function stop() { on = false; return snapshot(); }
function reset() { pilots.clear(); startedAt = Date.now(); return snapshot(); }

/** Read new lines from every game log touched in the last few hours. dir: the Gamelogs folder. */
function tick(dir) {
  if (!on) return false;
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.txt')); } catch { return false; }
  const recent = Date.now() - 3 * 3600000;
  let changed = false;
  for (const f of files) {
    const full = path.join(dir, f);
    let st; try { st = fs.statSync(full); } catch { continue; }
    if (st.mtimeMs < recent) continue;
    let off = offsets.get(full);
    if (off === undefined) {
      // Start from the end: only what happens after you press start counts
      let head = ''; try { const fd = fs.openSync(full, 'r'); const b = Buffer.alloc(Math.min(1200, st.size)); fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); head = b.toString('utf8'); } catch {}
      const li = /Listener:\s*(.+)/.exec(head);
      meta.set(full, li ? li[1].trim() : f.replace(/\.txt$/, ''));
      offsets.set(full, st.size);
      continue;
    }
    if (st.size <= off) { if (st.size < off) offsets.set(full, st.size); continue; }
    let text = '';
    try { const fd = fs.openSync(full, 'r'); const b = Buffer.alloc(st.size - off); fs.readSync(fd, b, 0, b.length, off); fs.closeSync(fd); text = b.toString('utf8'); } catch { continue; }
    offsets.set(full, st.size);
    const who = meta.get(full);
    for (const line of text.split(/\r?\n/)) { const e = parseLine(line); if (e && add(who, e)) changed = true; }
  }
  return changed;
}

function add(who, e) {
  const id = e.ore ? sde.typeIdByName(e.ore) : null;
  const p = pilots.get(who) || { started: Date.now(), events: [], residue: {} };
  if (e.residue) { const k = id || 0; p.residue[k] = (p.residue[k] || 0) + e.units; }
  else {
    if (!id) return false;
    const t = sde.type(id) || {};
    p.events.push({ at: Date.now(), typeId: id, units: e.units, m3: e.units * (t.volume || 0) });
  }
  pilots.set(who, p);
  return true;
}

async function refreshPrices() {
  const ids = [...new Set([...pilots.values()].flatMap(p => [...p.events.map(e => e.typeId), ...Object.keys(p.residue).map(Number).filter(Boolean)]))];
  const missing = ids.filter(id => !prices[id]);
  if (!missing.length && Date.now() - pricedAt < 10 * 60000) return;
  try { const r = await market.prices(ids, hub); for (const [id, p] of Object.entries(r)) prices[id] = p; pricedAt = Date.now(); } catch {}
}
const unitPrice = id => { const p = prices[id] || {}; return (basis === 'sell' ? p.sell : p.buy) || p.avg || 0; };

function snapshot() {
  const now = Date.now();
  const list = [...pilots.entries()].map(([name, p]) => {
    const span = Math.max(60000, now - p.started);
    const last10 = p.events.filter(e => now - e.at < 600000);
    const sum = (l, k) => l.reduce((n, e) => n + e[k], 0);
    const isk = l => l.reduce((n, e) => n + e.units * unitPrice(e.typeId), 0);
    const byOre = {};
    for (const e of p.events) { const o = byOre[e.typeId] = byOre[e.typeId] || { typeId: e.typeId, name: (sde.type(e.typeId) || {}).name || '', units: 0, m3: 0, isk: 0, cycles: 0 }; o.units += e.units; o.m3 += e.m3; o.isk += e.units * unitPrice(e.typeId); o.cycles++; }
    const resUnits = Object.values(p.residue).reduce((n, v) => n + v, 0);
    const resIsk = Object.entries(p.residue).reduce((n, [id, v]) => n + v * unitPrice(Number(id)), 0);
    const w10 = Math.max(60000, Math.min(600000, now - p.started));
    return { name, since: p.started, minutes: span / 60000, cycles: p.events.length, units: sum(p.events, 'units'), m3: sum(p.events, 'm3'), isk: isk(p.events),
      m3h: sum(p.events, 'm3') / span * 3600000, iskh: isk(p.events) / span * 3600000, m3hNow: sum(last10, 'm3') / w10 * 3600000, iskhNow: isk(last10) / w10 * 3600000,
      lastAt: p.events.length ? p.events[p.events.length - 1].at : null, residue: resUnits, residueIsk: resIsk,
      ores: Object.values(byOre).sort((a, b) => b.isk - a.isk) };
  }).sort((a, b) => b.iskh - a.iskh);
  const tot = k => list.reduce((n, p) => n + p[k], 0);
  return { on, startedAt, hub, basis, pilots: list, totals: { m3: tot('m3'), isk: tot('isk'), m3h: tot('m3h'), iskh: tot('iskh'), m3hNow: tot('m3hNow'), iskhNow: tot('iskhNow'), residue: tot('residue'), residueIsk: tot('residueIsk') } };
}

module.exports = { start, stop, reset, tick, snapshot, refreshPrices, running: () => on, _parseLine: parseLine };
