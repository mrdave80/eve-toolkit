'use strict';
/* Combat simulator: two fits shoot each other, second by second. Each side's damage is split by type and
   reduced by the other's resists on the layer being shot; active repairs run while the capacitor lasts;
   overheated modules give their bonus until they burn out. A rough guide for "what if", not a full fight. */
const fitcheck = require('./fitcheck');
const fitengine = require('./fitengine');
const skillplan = require('./skillplan');

const LAYERS = ['shield', 'armor', 'hull'];
const TYPES = ['em', 'th', 'ki', 'ex'];

async function side(o) {
  const fit = fitcheck.parse(String(o.eft || ''));
  if (!fit || !fit.shipTypeId) throw new Error('Paste a fit in EFT format (copy it from the fitting window).');
  let skills = null, pilot = null;
  if (o.charId) { try { skills = Object.fromEntries((await skillplan.charState(Number(o.charId))).levels); pilot = Number(o.charId); } catch { skills = null; } }
  const cold = await fitengine.stats(fit, skills);
  const hot = o.overload ? await fitengine.stats(fit, skills, { overload: true }) : null;
  return { fit, cold, hot, applied: Math.max(0, Math.min(100, Number(o.applied ?? 100))) / 100, overload: !!o.overload, pilot, label: o.label || fit.name || fit.ship };
}

/** Damage a layer takes from a damage profile (per second), after that layer's resists. */
function hit(profile, resists, mult) {
  let n = 0;
  for (let i = 0; i < 4; i++) n += (profile[TYPES[i]] || 0) * mult * (1 - (resists[i] ?? 0));
  return n;
}

/**
 * a, b: { eft, charId, overload, applied (% of damage that lands) }; o: { seconds (max), heatSeconds (how long overheating lasts) }
 */
async function simulate(a, b, o = {}) {
  const A = await side(a), B = await side(b);
  const maxT = Math.max(30, Math.min(1800, Number(o.seconds) || 600));
  const heatT = Math.max(0, Math.min(600, Number(o.heatSeconds ?? 60)));
  const mk = s => ({ hp: { ...s.cold.hp }, max: { ...s.cold.hp }, dealt: 0, taken: 0, dead: null });
  const st = [mk(A), mk(B)];
  const sides = [A, B];
  const series = [];
  const now = (s, t) => (s.hot && t < heatT ? s.hot : s.cold);
  for (let t = 0; t <= maxT; t++) {
    const row = { t };
    for (let i = 0; i < 2; i++) { const s = st[i]; const tot = s.max.shield + s.max.armor + s.max.hull; row['p' + i] = tot ? (s.hp.shield + s.hp.armor + s.hp.hull) / tot * 100 : 0; }
    if (t % 5 === 0 || st.some(s => s.dead !== null && s.dead === t)) series.push(row);
    if (st.some(s => s.dead !== null)) break;
    for (let i = 0; i < 2; i++) {
      const me = sides[i], them = sides[1 - i], sMe = st[i], sThem = st[1 - i];
      const myStats = now(me, t), theirStats = now(them, t);
      // Their repairs this second, while their capacitor lasts
      const capOk = theirStats.cap.stable || theirStats.cap.lastsSeconds === null || t < theirStats.cap.lastsSeconds;
      if (capOk) {
        sThem.hp.shield = Math.min(sThem.max.shield, sThem.hp.shield + (theirStats.rep.shield || 0) + (theirStats.rep.passive || 0) * 0.6);
        sThem.hp.armor = Math.min(sThem.max.armor, sThem.hp.armor + (theirStats.rep.armor || 0));
        sThem.hp.hull = Math.min(sThem.max.hull, sThem.hp.hull + (theirStats.rep.hull || 0));
      } else sThem.hp.shield = Math.min(sThem.max.shield, sThem.hp.shield + (theirStats.rep.passive || 0) * 0.6);
      // My damage, layer by layer
      let left = 1;   // share of this second still to spend
      for (const L of LAYERS) {
        if (left <= 0) break;
        if (sThem.hp[L] <= 0) continue;
        const per = hit(myStats.profile || { em: myStats.dps / 4, th: myStats.dps / 4, ki: myStats.dps / 4, ex: myStats.dps / 4 }, (theirStats.resists[L] || []).map(x => x ?? 0), me.applied);
        if (per <= 0) break;
        const dmg = Math.min(sThem.hp[L], per * left);
        sThem.hp[L] -= dmg; sMe.dealt += dmg; sThem.taken += dmg;
        left -= dmg / per;
      }
      if (sThem.hp.hull <= 0.5 && sThem.dead === null) sThem.dead = t + 1;
    }
  }
  const out = sides.map((s, i) => {
    const c = s.cold, h = s.hot;
    const vs = sides[1 - i].cold;
    const eff = L => hit(c.profile || {}, (vs.resists[L] || []).map(x => x ?? 0), s.applied);
    return { label: s.label, ship: s.fit.ship, shipTypeId: s.fit.shipTypeId, overload: s.overload, applied: s.applied * 100,
      dps: c.dps, dpsHot: h ? h.dps : null, ehp: c.ehp, hp: c.hp, profile: c.profile, resists: c.resists, rep: c.rep, cap: c.cap, speed: c.speed, sig: c.sig,
      effective: { shield: eff('shield'), armor: eff('armor'), hull: eff('hull') }, dealt: st[i].dealt, diedAt: st[i].dead,
      left: (st[i].hp.shield + st[i].hp.armor + st[i].hp.hull) / Math.max(1, c.hp.shield + c.hp.armor + c.hp.hull) * 100 };
  });
  const d0 = out[0].diedAt, d1 = out[1].diedAt;
  const winner = d0 && d1 ? (d0 > d1 ? 0 : d1 > d0 ? 1 : null) : d0 ? 1 : d1 ? 0 : null;
  return { sides: out, series, seconds: maxT, heatSeconds: heatT, winner, draw: winner === null };
}

module.exports = { simulate, _hit: hit };
