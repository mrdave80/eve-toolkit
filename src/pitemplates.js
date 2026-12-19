'use strict';
/* PI colony templates: save a colony's layout (planet type, what the extractors pull, factories by schematic,
   storage and launchpads) and check every other colony against it. ESI can't build colonies, so a template is a
   checklist for setting one up in game, and a way to spot colonies that have drifted from the plan. */
const store = require('./store');

const list = () => { const d = store.get(); d.piTemplates = Array.isArray(d.piTemplates) ? d.piTemplates : []; return d.piTemplates; };

/** A template from a colony as the Planets page has it. */
function fromColony(p, name) {
  const count = arr => { const m = {}; for (const x of arr) if (x) m[x] = (m[x] || 0) + 1; return m; };
  return {
    id: 't' + Date.now().toString(36), name: String(name || `${p.type} ${p.name}`).slice(0, 60), planetType: String(p.type || '').toLowerCase(),
    extractors: count((p.extractors || []).map(e => e.product).filter(x => x && x !== 'Not configured')),
    heads: Math.max(0, ...(p.extractors || []).map(e => e.heads || 0)),
    factories: count((p.factories || []).map(f => f.schematic).filter(x => x && x !== 'Idle')),
    launchpads: p.launchpads || 0, storage: (p.storage || []).filter(s => /Storage/i.test(s.facility)).length,
    ccLevel: p.upgradeLevel || 0, from: p.name, created: new Date().toISOString()
  };
}

function save(colony, name) { const t = fromColony(colony, name); const l = list(); l.push(t); if (l.length > 100) l.shift(); store.save('piTemplates'); return l; }
function remove(id) { const d = store.get(); d.piTemplates = list().filter(t => t.id !== id); store.save('piTemplates'); return d.piTemplates; }
function rename(id, name) { const t = list().find(x => x.id === id); if (t) { t.name = String(name).slice(0, 60); store.save('piTemplates'); } return list(); }

/** How a colony differs from a template: what's missing and what's extra. */
function diff(t, p) {
  const c = fromColony(p);
  const out = [];
  const cmp = (want, have, label) => {
    for (const [k, n] of Object.entries(want)) { const h = have[k] || 0; if (h < n) out.push({ kind: 'missing', text: `${n - h} more ${label} for ${k}` }); }
    for (const [k, n] of Object.entries(have)) { const w = want[k] || 0; if (n > w) out.push({ kind: 'extra', text: `${n - w} ${label}${n - w === 1 ? '' : 's'} for ${k} not in the template` }); }
  };
  cmp(t.extractors, c.extractors, 'extractor');
  cmp(t.factories, c.factories, 'factory');
  if (c.launchpads < t.launchpads) out.push({ kind: 'missing', text: `${t.launchpads - c.launchpads} more launchpad${t.launchpads - c.launchpads === 1 ? '' : 's'}` });
  if (c.storage < t.storage) out.push({ kind: 'missing', text: `${t.storage - c.storage} more storage facilit${t.storage - c.storage === 1 ? 'y' : 'ies'}` });
  if (c.ccLevel < t.ccLevel) out.push({ kind: 'missing', text: `Command center upgrade ${c.ccLevel} of ${t.ccLevel}` });
  return out;
}

/** Every colony checked against the templates for its planet type. colonies: [{ pilot, ...planet }] */
function check(colonies) {
  const tl = list();
  return colonies.map(p => {
    const same = tl.filter(t => t.planetType === String(p.type || '').toLowerCase());
    if (!same.length) return { ...slim(p), template: null, diffs: [] };
    const scored = same.map(t => ({ t, d: diff(t, p) })).sort((a, b) => a.d.length - b.d.length);
    return { ...slim(p), template: { id: scored[0].t.id, name: scored[0].t.name }, diffs: scored[0].d };
  });
}
const slim = p => ({ pilot: p.pilot, charId: p.charId, planetId: p.planetId, name: p.name, type: p.type, system: p.system });

/** The steps to set up a new colony from a template. */
function checklist(t) {
  const steps = [];
  if (t.ccLevel) steps.push(`Upgrade the command center to level ${t.ccLevel}.`);
  for (const [k, n] of Object.entries(t.extractors)) steps.push(`Place ${n} extractor${n === 1 ? '' : 's'} on ${k}${t.heads ? `, up to ${t.heads} heads each` : ''}.`);
  for (const [k, n] of Object.entries(t.factories)) steps.push(`Build ${n} factor${n === 1 ? 'y' : 'ies'} making ${k}.`);
  if (t.storage) steps.push(`Build ${t.storage} storage facilit${t.storage === 1 ? 'y' : 'ies'}.`);
  if (t.launchpads) steps.push(`Build ${t.launchpads} launchpad${t.launchpads === 1 ? '' : 's'}.`);
  steps.push('Link everything, then set up routes from the extractors to storage and from storage to each factory.');
  return steps;
}

module.exports = { list, save, remove, rename, check, checklist, fromColony, diff };
