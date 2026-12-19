'use strict';
/* Military Campaigns (December 2026): the empire campaigns and their objectives, from ESI, joined to what the
   game data says each one is (title, who issues it, how you contribute, what it pays).
   A pilot's own objectives need esi.activity.char:read, which is an opt-in scope.
   Also: skyhooks open to theft right now (public). */
const esi = require('./esi');
const sde = require('./sde');
const store = require('./store');

const ACT_SCOPE = 'esi.activity.char:read';

// How each objective is advanced, in words.
const HOW = {
  CompleteAgentMission: 'Run agent missions', MineOre: 'Mine ore', HackSomething: 'Hack data and relic sites', Manufacture: 'Manufacture items',
  DamageShip: 'Damage enemy ships', CaptureDefendFWComplex: 'Capture or defend FW complexes', ItemTraded: 'Trade items on the market',
  KillNPC: 'Destroy NPCs', KillCapsuleer: 'Destroy capsuleers', RemoteRepairArmorOrShield: 'Remote repair other pilots'
};
const howText = k => HOW[k] || String(k || '').replace(/([a-z])([A-Z])/g, '$1 $2') || 'Take part';

/** Follow ESI's cursor (older pages via `before`) until a page comes back empty. */
async function allObjectives(path, charId) {
  const out = [], seen = new Set();
  let before = null;
  for (let i = 0; i < 20; i++) {
    const r = await esi.get(path + (before ? `?before=${encodeURIComponent(before)}` : ''), charId);
    const list = (r && r.objectives) || [];
    let added = 0;
    for (const o of list) if (!seen.has(o.id)) { seen.add(o.id); out.push(o); added++; }
    before = r && r.cursor && r.cursor.before;
    if (!added || !before) break;
  }
  return out;
}

function defs() { try { return sde.campaignDefs(); } catch { return { campaigns: {}, objectives: {}, read: false }; } }

/** Every campaign with its objectives: what ESI says now, plus the game data. */
async function list() {
  const d = defs();
  const r = await esi.get('/military-campaigns');
  const camps = ((r && r.campaigns) || []).filter(c => c.state !== 'Unspecified');
  const out = [];
  for (const c of camps) {
    const def = d.campaigns[c.id] || {};
    let objs = [];
    if (c.state === 'Active') { try { objs = await allObjectives(`/military-campaigns/${c.id}/objectives`); } catch { objs = []; } }
    out.push({
      id: c.id, state: c.state, progress: c.progress, started: c.started || null, finished: c.finished || null,
      title: def.title || 'Campaign', subtitle: def.subtitle || '', faction: def.faction || '', factionId: def.factionId || null, target: def.target || null, race: def.race || '',
      objectives: objs.map(o => objective(o, d)).sort((a, b) => (a.state === 'Active' ? 0 : 1) - (b.state === 'Active' ? 0 : 1) || (a.title || '').localeCompare(b.title || ''))
    });
  }
  out.sort((a, b) => (a.state === 'Active' ? 0 : 1) - (b.state === 'Active' ? 0 : 1) || Date.parse(b.started || 0) - Date.parse(a.started || 0));
  return { campaigns: out, defsKnown: d.read };
}

function objective(o, d) {
  const def = d.objectives[o.id] || {};
  const target = def.target || null;
  return {
    id: o.id, state: o.state, progress: o.progress, target, pct: target ? Math.min(100, o.progress / target * 100) : null,
    started: o.started || null, finished: o.finished || null, lastModified: o.last_modified,
    participants: o.participants || { total: 0, committed: 0, contributors: 0 },
    title: def.title || 'Objective', subtitle: def.subtitle || '', career: def.career || '', how: howText(def.how), howKey: def.how || '',
    corp: def.corp || '', corpId: def.corpId || null, maxPer: def.maxPer || null, isk: def.isk || null, lp: def.lp || null, known: !!def.title
  };
}

/** What a pilot has committed to and put in. null when the pilot doesn't share activity. */
async function mine(charId) {
  const c = (store.get().characters || []).find(x => x.id === Number(charId));
  if (!c || !(c.scopes || []).includes(ACT_SCOPE)) return null;
  const list = await allObjectives(`/characters/${c.id}/military-campaigns/objectives`, c.id);
  return list.map(o => ({ id: o.id, campaignId: o.campaign_id, committed: !!o.is_committed, contributed: o.contributed || 0, lastModified: o.last_modified }));
}

/** Everything the page needs, with each sharing pilot's own part. */
async function overview() {
  const base = await list();
  const pilots = [];
  for (const c of store.get().characters || []) {
    const shares = (c.scopes || []).includes(ACT_SCOPE);
    let objs = null, error = null;
    if (shares) { try { objs = await mine(c.id); } catch (e) { error = e.message; } }
    pilots.push({ id: c.id, name: c.name, shares, objectives: objs, error });
  }
  return { ...base, pilots, scope: ACT_SCOPE };
}

/** New objectives opened since the last look, for an alert. Remembers what it has seen. */
async function checkNew() {
  const data = store.get();
  const st = data.campaignWatch = data.campaignWatch || { seen: [], primed: false };
  const { campaigns } = await list();
  const fresh = [];
  const ids = [];
  for (const c of campaigns) for (const o of c.objectives) {
    ids.push(o.id);
    if (o.state === 'Active' && !st.seen.includes(o.id)) fresh.push({ campaign: c.title, ...o });
  }
  const primed = st.primed;
  st.seen = [...new Set([...st.seen, ...ids])].slice(-500);
  st.primed = true;
  store.save('campaignWatch');
  return primed ? fresh : [];
}

/** Skyhooks whose reagent silo can be raided right now, or soon. */
async function raidableSkyhooks() {
  const r = await esi.get('/skyhooks/raidable');
  const list = (r && r.skyhooks) || [];
  const now = Date.now();
  let planets = {};
  try { planets = await planetNames(list.map(s => s.planet_id)); } catch {}
  return list.map(s => {
    let sys = null; try { sys = sde.system(s.solar_system_id); } catch {}
    const start = Date.parse(s.theft_vulnerability.start), end = Date.parse(s.theft_vulnerability.end);
    return { planetId: s.planet_id, planet: planets[s.planet_id] || null, systemId: s.solar_system_id, system: sys ? sys.name : String(s.solar_system_id),
      region: sys ? sys.region : '', security: sys ? sys.security : null, start: s.theft_vulnerability.start, end: s.theft_vulnerability.end, open: start <= now && end > now };
  }).filter(s => Date.parse(s.end) > now).sort((a, b) => (b.open - a.open) || Date.parse(a.start) - Date.parse(b.start));
}

async function planetNames(ids) {
  const out = {};
  const uniq = [...new Set(ids)].slice(0, 1000);
  for (let i = 0; i < uniq.length; i += 500) {
    const r = await esi.rawRequest('/universe/names/', { method: 'POST', body: uniq.slice(i, i + 500) });
    for (const n of (r && r.body) || []) out[n.id] = n.name;
  }
  return out;
}

module.exports = { list, mine, overview, checkNew, raidableSkyhooks, howText, ACT_SCOPE };
