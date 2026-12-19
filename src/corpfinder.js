'use strict';
/* Corp finder by timezone: which corps are busy when you play. Candidates come from the most active corps in a
   region or system on zKillboard (or a list you paste), and each is scored by how much of its killboard activity
   falls in your hours (EVE time). */
const sde = require('./sde');
const esi = require('./esi');
const { zk } = require('./zkill');

const inWindow = (h, from, to) => (from <= to ? h >= from && h < to : h >= from || h < to);

/** zKillboard activity heat map ({ day: { hour: kills } }) to kills per hour of the day. */
function hours(activity) {
  const out = new Array(24).fill(0);
  if (!activity) return out;
  for (const [day, row] of Object.entries(activity)) {
    if (!/^\d$/.test(day) || !row || typeof row !== 'object') continue;
    for (const [h, n] of Object.entries(row)) if (/^\d+$/.test(h) && Number(h) < 24) out[Number(h)] += Number(n) || 0;
  }
  return out;
}

/** Share of a corp's activity inside the window, and how much there is. */
function score(hrs, from, to) {
  const total = hrs.reduce((n, x) => n + x, 0);
  const inside = hrs.reduce((n, x, h) => n + (inWindow(h, from, to) ? x : 0), 0);
  const peak = hrs.indexOf(Math.max(...hrs));
  return { total, inside, share: total ? inside / total : 0, peak: total ? peak : null };
}

/**
 * o: { from, to (EVE hours 0-23), region (name) | system (name), corps (names or ids, pasted), limit, includeNpc }
 */
async function find(o = {}) {
  const from = Math.max(0, Math.min(23, Math.round(Number(o.from) || 0))), to = Math.max(0, Math.min(24, Math.round(o.to === undefined || o.to === '' ? 4 : Number(o.to))));
  let ids = [];
  let source = '';
  if (o.corps && String(o.corps).trim()) {
    const names = String(o.corps).split(/[\n,]/).map(s => s.trim()).filter(Boolean).slice(0, 40);
    const r = await esi.rawRequest('/universe/ids/', { method: 'POST', body: names.filter(n => !/^\d+$/.test(n)) }).catch(() => ({ body: {} }));
    ids = [...names.filter(n => /^\d+$/.test(n)).map(Number), ...((r.body && r.body.corporations) || []).map(c => c.id)];
    source = 'your list';
  } else {
    let path = null;
    if (o.system) { const id = sde.systemIdByName(o.system); if (!id) throw new Error(`Unknown system "${o.system}".`); path = `/stats/solarSystemID/${id}/`; source = sde.system(id).name; }
    else if (o.region) { const r = require('./couriers').regions().find(x => x.name.toLowerCase() === String(o.region).trim().toLowerCase()); if (!r) throw new Error(`Unknown region "${o.region}".`); path = `/stats/regionID/${r.id}/`; source = r.name; }
    else throw new Error('Pick a region or a system, or paste some corp names.');
    const st = await zk(path, 3600000);
    const lists = (st && st.topLists) || [];
    const corpList = lists.find(l => l.type === 'corporation');
    ids = ((corpList && corpList.values) || []).map(v => v.corporationID || v.id).filter(Boolean);
    const all = (st && st.topAllTime) || []; const ac = all.find(l => l.type === 'corporation');
    for (const v of ((ac && ac.data) || [])) if (v.corporationID && !ids.includes(v.corporationID)) ids.push(v.corporationID);
  }
  ids = [...new Set(ids)].filter(id => o.includeNpc || id >= 2000000).slice(0, Math.max(5, Math.min(30, Number(o.limit) || 15)));
  if (!ids.length) throw new Error('No corps found to check.');
  const rows = [];
  for (const id of ids) {
    const [st, info] = await Promise.all([zk(`/stats/corporationID/${id}/`, 6 * 3600000).catch(() => null), esi.safe(() => esi.get(`/corporations/${id}/`))]);
    const hrs = hours(st && st.activity);
    const sc = score(hrs, from, to);
    const inf = esi.ok(info) ? info : {};
    rows.push({ id, name: inf.name || (st && st.info && st.info.name) || String(id), ticker: inf.ticker || '', members: inf.member_count || null, allianceId: inf.alliance_id || null,
      warEligible: inf.war_eligible ?? null, hours: hrs, ...sc, kills: st ? st.shipsDestroyed || 0 : 0, losses: st ? st.shipsLost || 0 : 0, danger: st ? st.dangerRatio ?? null : null,
      recruiting: /recruit/i.test(String(inf.description || '')) });
  }
  rows.sort((a, b) => (b.share * Math.min(1, b.total / 200)) - (a.share * Math.min(1, a.total / 200)));
  return { from, to, source, rows };
}

module.exports = { find, _hours: hours, _score: score, _inWindow: inWindow };
