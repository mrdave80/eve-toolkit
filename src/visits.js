'use strict';
/* Systems each pilot has visited, for the exploration achievements (Blessed Pilgrim and the other empire tours,
 * Historic Wanderer, Stellar Explorations…). Read from EVE's Local chat logs: every log starts with the system
 * you were in and adds a "Channel changed to Local : <system>" line at each jump. The whole history on this PC
 * is read once, then only what's been added since, so it stays quick. Nothing is sent anywhere. */

const fs = require('fs');
const path = require('path');
const store = require('./store');
const sde = require('./sde');

const CHANGE = /\[\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s*\][^\n]*?Channel changed to Local\s*:\s*([^\r\n*]+)/g;
const HEAD_SYS = /solarsystemid2'?\s*,\s*(\d+)/;
const HEAD_START = /Session started:\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/;
const HEAD_LISTENER = /Listener:\s*(.+)/;
const ts = (y, mo, d, h, mi, s) => Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);

function data() {
  const d = store.get();
  if (!d.visits || typeof d.visits !== 'object') d.visits = {};
  if (!d.visitScan || typeof d.visitScan !== 'object') d.visitScan = { files: {} };
  if (!d.visitScan.files) d.visitScan.files = {};
  return d;
}
let dirty = false;
const flush = () => { if (dirty) { dirty = false; store.save('visits'); store.save('visitScan'); } };

/** Note a visit. who: pilot name. at: ms (default now). Keeps the latest time and a count of visits. */
function record(who, systemId, at = Date.now()) {
  if (!who || !systemId) return false;
  const v = data().visits;
  const p = v[who] || (v[who] = {});
  const e = p[systemId];
  if (!e) { p[systemId] = [at, 1]; dirty = true; return true; }
  if (at > e[0] + 60000) { e[0] = at; e[1] = (e[1] || 1) + 1; dirty = true; }
  return false;
}

function decode(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) buf = buf.subarray(2);
  const even = buf.length - (buf.length % 2);
  return buf.subarray(0, even).toString('utf16le');
}

const chatDir = () => path.join(require('./intel').logsRoot(), 'Chatlogs');

/** Read one Local log from where we stopped. Returns how many new systems it added. */
async function readFile(full, st) {
  const scan = data().visitScan.files;
  const name = path.basename(full);
  const prev = scan[name] || null;
  if (prev && prev.size === st.size) return 0;
  let off = prev && prev.size < st.size ? prev.size : 0;
  let meta = off ? prev : { listener: null };
  const fh = await fs.promises.open(full, 'r');
  let text;
  try {
    const len = st.size - off;
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, off);
    text = decode(buf);
  } finally { await fh.close(); }
  let added = 0;
  if (!off) {
    const head = text.slice(0, 3000);
    const li = HEAD_LISTENER.exec(head);
    meta = { listener: li ? li[1].trim() : null };
    const sys = HEAD_SYS.exec(head), start = HEAD_START.exec(head);
    if (meta.listener && sys && sde.ready() && sde.system(Number(sys[1]))) {
      if (record(meta.listener, Number(sys[1]), start ? ts(start[1], start[2], start[3], start[4], start[5], start[6]) : st.mtimeMs)) added++;
    }
  }
  if (meta.listener && sde.ready()) {
    CHANGE.lastIndex = 0;
    let m;
    while ((m = CHANGE.exec(text))) {
      const id = sde.systemIdByName(m[7].trim());
      if (id && record(meta.listener, id, ts(m[1], m[2], m[3], m[4], m[5], m[6]))) added++;
    }
  }
  // Keep an even byte count, so a half-written character is read next time.
  scan[name] = { size: st.size - ((st.size - off) % 2), listener: meta.listener };
  dirty = true;
  return added;
}

let busy = false;
/**
 * Read the Local logs: all of them the first time (onProgress gets {done, total}), then only new lines.
 * recentOnly: just files changed in the last two days (the background tick).
 */
async function scan({ recentOnly = false, onProgress } = {}) {
  if (busy) return { busy: true };
  if (!sde.ready()) throw new Error('Download the game data first (Settings → Game data).');
  busy = true;
  try {
    let names;
    try { names = (await fs.promises.readdir(chatDir())).filter(f => /^Local_\d{8}_\d{6}(_\d+)?\.txt$/i.test(f)); require('./logdir').forget(chatDir()); }
    catch { throw new Error(`EVE's chat logs weren't found at ${chatDir()}. Set the log folder in Tools → Intel → Settings.`); }
    const since = Date.now() - 2 * 86400000;
    let done = 0, added = 0, files = 0;
    for (const f of names) {
      const full = path.join(chatDir(), f);
      // A quick look only needs the last two days: skip older sessions by the date in the name, without a disk read
      if (recentOnly) { const t = require('./logdir').startedAt(f); if (t !== null && t < since - 26 * 3600000) { done++; continue; } }
      let st; try { st = await fs.promises.stat(full); } catch { continue; }
      if (recentOnly && st.mtimeMs < since) continue;
      try { const n = await readFile(full, st); added += n; if (n) files++; } catch { /* locked or unreadable: next time */ }
      if (++done % 25 === 0) { if (onProgress) onProgress({ done, total: names.length }); await new Promise(r => setImmediate(r)); }
    }
    data().visitScan.lastScan = new Date().toISOString();
    if (!recentOnly) data().visitScan.fullScan = new Date().toISOString();
    dirty = true; flush();
    return { files: names.length, added, changed: files };
  } finally { busy = false; }
}

/** Visited systems for a pilot name, or for every pilot together when who is '*'. Map systemId -> {at, n}. */
function visited(who) {
  const v = data().visits;
  const out = new Map();
  const add = p => { for (const [id, e] of Object.entries(p || {})) { const cur = out.get(Number(id)); if (!cur || e[0] > cur.at) out.set(Number(id), { at: e[0], n: (cur ? cur.n : 0) + (e[1] || 1) }); } };
  if (who === '*') Object.values(v).forEach(add); else add(v[who]);
  return out;
}
function pilots() { return Object.entries(data().visits).map(([name, p]) => ({ name, systems: Object.keys(p).length })).sort((a, b) => b.systems - a.systems); }
function status() { const s = data().visitScan; return { lastScan: s.lastScan || null, fullScan: s.fullScan || null, files: Object.keys(s.files).length, busy }; }
/** Mark or unmark a system by hand (for visits before your logs start, or on another PC). */
function mark(who, systemId, on) {
  const v = data().visits;
  if (on) record(who, Number(systemId), Date.now());
  else if (v[who]) { delete v[who][systemId]; dirty = true; }
  flush();
}

let timer = null;
function start() {
  if (timer) return;
  // Every minute: new lines in today's Local logs.
  timer = setInterval(() => { if (data().visitScan.fullScan) scan({ recentOnly: true }).catch(() => {}); }, 60000);
}

module.exports = { record, scan, visited, pilots, status, mark, start, flush, _readFile: readFile };
