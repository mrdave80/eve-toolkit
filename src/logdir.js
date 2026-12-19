'use strict';
/* EVE's log folders can hold tens of thousands of files. Reading the folder and checking every file each
   second or two made the app stutter, so: the listing is cached for a few seconds, and files whose name says
   they started long ago are skipped without touching the disk. EVE names logs Channel_YYYYMMDD_HHMMSS(_id).txt
   with the time the session started, and a session ends at downtime, so a file can't have been written more
   than about a day after the time in its name. */
const fs = require('fs');

const cache = new Map();   // dir -> { at, names }
const SESSION_MS = 26 * 3600000;

/** File names in a folder (.txt only), read at most every ttl ms. */
function list(dir, ttl = 10000) {
  const hit = cache.get(dir);
  if (hit && Date.now() - hit.at < ttl) return hit.names;
  const names = fs.readdirSync(dir).filter(f => f.endsWith('.txt'));
  cache.set(dir, { at: Date.now(), names });
  return names;
}

/** When the session in a log's name started (ms), or null if the name doesn't say. */
function startedAt(name) {
  const m = /_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(?:_\d+)?\.txt$/.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

/** Names that could have been written in the last maxAgeMs (by the date in the name). */
function recent(dir, maxAgeMs, ttl) {
  const cut = Date.now() - maxAgeMs - SESSION_MS;
  return list(dir, ttl).filter(f => { const t = startedAt(f); return t === null || t >= cut; });
}

const forget = dir => { if (dir) cache.delete(dir); else cache.clear(); };

module.exports = { list, recent, startedAt, forget };
