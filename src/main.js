// EVE Toolkit, copyright © 2026 Mr Frank. SPDX-License-Identifier: GPL-3.0-or-later
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, shell, nativeImage, dialog, clipboard, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const auth = require('./auth');
const esi = require('./esi');
const extra = require('./esi-extra');
const corp = require('./corp');
const workspace = require('./workspace');
const discord = require('./discord');
const audit = require('./audit');
const fleetTracker = require('./fleet-tracker');
const wormhole = require('./wormhole');
const sde = require('./sde');
const market = require('./market');
const skillplan = require('./skillplan');
const doctrines = require('./doctrines');
const industry = require('./industry');
const appraise = require('./appraise');
const daily = require('./daily');
const timers = require('./timers');
const farm = require('./farm');
const whinfo = require('./whinfo');
const trade = require('./trade');
const moonscan = require('./moonscan');
const items = require('./items');
const charvalue = require('./charvalue');
const bargains = require('./bargains');
const planets = require('./planets');
const fitcheck = require('./fitcheck');
const whshare = require('./whshare');
const whimport = require('./whimport');
const tradetools = require('./tradetools');
const nav = require('./nav');
const intel = require('./intel');
const finance = require('./finance');
const pilotintel = require('./pilotintel');
const routewatch = require('./routewatch');
const phone = require('./phone');
const clipwatch = require('./clipwatch');
const minesites = require('./minesites');
const pilotalerts = require('./pilotalerts');
const couriers = require('./couriers');
const bridges = require('./bridges');
const livemap = require('./livemap');
const syscard = require('./syscard');
const pricewatch = require('./pricewatch');
const hunting = require('./hunting');
const whresidents = require('./whresidents');
const pve = require('./pve');
const overlay = require('./overlay');
const shame = require('./shame');
const diag = require('./diag');
process.on('uncaughtException', e => diag.error('crash', e));
process.on('unhandledRejection', e => diag.error('promise', e));
phone.setAwayCheck(() => !win || win.isDestroyed() || !win.isFocused() || !win.isVisible());

// 1.5.0 rename to EVE Toolkit: the data folder follows the product name, so carry over settings, logins and game data once.
(function migrateFromEveCompanion() {
  try {
    const now = app.getPath('userData');
    const old = path.join(app.getPath('appData'), 'EVE Companion');
    if (now === old || fs.existsSync(path.join(now, 'companion-data.json')) || !fs.existsSync(path.join(old, 'companion-data.json'))) return;
    const skip = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Crashpad', 'blob_storage', 'logs']);
    fs.mkdirSync(now, { recursive: true });
    // Copy file by file so one locked or broken entry (Chromium's Singleton* links, a lockfile) doesn't stop the rest.
    // The settings file goes last: its presence is what marks the copy as done.
    const files = fs.readdirSync(old).filter(f => !skip.has(f) && !/^Singleton|^lockfile$|\.tmp$/i.test(f)).sort((a, b) => (a === 'companion-data.json') - (b === 'companion-data.json'));
    for (const f of files) {
      try { fs.cpSync(path.join(old, f), path.join(now, f), { recursive: true, force: false, errorOnExist: false }); }
      catch (e) { console.error('Could not copy', f, e.message); }
    }
    fs.writeFileSync(path.join(now, 'migrated-from-eve-companion.txt'), `Copied from ${old} on ${new Date().toISOString()}\nThe old folder can be deleted once everything works.\n`);
  } catch (e) { console.error('Data migration failed', e); }
})();

app.setAppUserModelId('net.evetoolkit.desktop');

// One copy at a time. A newer version launched while an older one runs
// tells the old copy, which relaunches the new exe and exits.
const launchPath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
if (!app.requestSingleInstanceLock({ version: app.getVersion(), execPath: launchPath })) {
  app.quit();
}

function newerVersion(a, b) {
  const pa = String(a || '0').split('.').map(Number), pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

let win = null;
let tray = null;
let quitting = false;
let pollTimer = null;

const ICON = path.join(__dirname, '..', 'build', 'icon.png');

// Opens at 1920 x 1230 (half as big again as the old 1280 x 820), shrunk to fit the screen,
// then remembers wherever the user moves or resizes it.
function startBounds() {
  const saved = store.get().settings.windowBounds;
  const areas = screen.getAllDisplays().map(d => d.workArea);
  if (saved && saved.width >= 960 && saved.height >= 600 && areas.some(a => saved.x + 80 >= a.x && saved.y >= a.y - 10 && saved.x + 80 <= a.x + a.width && saved.y + 40 <= a.y + a.height))
    return { ...saved, maximized: !!saved.maximized };
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.max(960, Math.min(1920, Math.round(wa.width * 0.92))), height = Math.max(600, Math.min(1230, Math.round(wa.height * 0.92)));
  return { width, height, x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2) };
}

function createWindow() {
  const b = startBounds();
  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: store.get().settings.themeBg || '#0a0e13',
    title: `EVE Toolkit ${app.getVersion()}`,
    icon: ICON,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      backgroundThrottling: false, // keep intel, speech and timers on time while minimised to the tray
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  win.setMenuBarVisibility(false);
  // Ctrl+W closes the current tab, not the window (the hidden default menu would close the window)
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && (input.control || input.meta) && !input.alt && !input.shift && String(input.key).toLowerCase() === 'w') { e.preventDefault(); win.webContents.send('tabs:closeCurrent'); } });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (b.maximized) win.maximize(); win.show(); });
  let boundsTimer = null;
  const keepBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      const max = win.isMaximized();
      const nb = max ? (store.get().settings.windowBounds || win.getNormalBounds()) : win.getBounds();
      store.get().settings.windowBounds = { x: nb.x, y: nb.y, width: nb.width, height: nb.height, maximized: max };
      store.save();
    }, 600);
  };
  win.on('resize', keepBounds); win.on('move', keepBounds); win.on('maximize', keepBounds); win.on('unmaximize', keepBounds);
  win.webContents.on('did-finish-load', () => { const z = store.get().settings.zoom; if (z && z !== 1) win.webContents.setZoomFactor(z); });

  // Links open in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); }
  });

  win.on('close', e => {
    if (!quitting && store.get().settings.minimizeToTray && tray) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip(`EVE Toolkit ${app.getVersion()}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open EVE Toolkit', click: showWindow },
      { label: 'Check skill queues now', click: () => checkQueues(true) },
      { label: 'Show / hide overlay (Ctrl+Shift+O)', click: () => overlay.toggle() },
      { label: 'Lock / unlock overlay (Ctrl+Shift+L)', click: () => overlay.setLocked(!overlay.cfg().locked) },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', showWindow);
  } catch (e) {
    tray = null;
  }
}

// ---------- Background skill queue watch ----------

let queuesRunning = false;
async function checkQueues(manual = false) {
  if (queuesRunning && !manual) return;
  queuesRunning = true;
  try { await checkQueuesRun(manual); } finally { queuesRunning = false; }
}
async function checkQueuesRun(manual) {
  const data = store.get();
  if (!data.characters.length) return;
  const results = [];
  // Four pilots at a time: with 50+ pilots a one-by-one pass would take most of the refresh interval.
  const todo = data.characters.filter(c => !c.needsReauth);
  const one = async c => {
    try {
      const o = await esi.overview(c.id);
      results.push(o);
      if (!data.settings.notifications) return;
      let key = null, body = null;
      const hoursLeft = o.queueEnd ? (Date.parse(o.queueEnd) - Date.now()) / 3.6e6 : 0;
      if (o.queueLength === 0) { key = 'empty'; body = 'Skill queue is empty. Nothing is training.'; }
      else if (o.paused) { key = 'paused'; body = 'Skill queue is paused.'; }
      else if (hoursLeft < 24) { key = 'short:' + o.queueEnd; body = `Skill queue ends in ${Math.max(0, Math.floor(hoursLeft))}h ${Math.floor((hoursLeft % 1) * 60)}m.`; }
      if (key && (manual || data.notified[c.id] !== key)) {
        data.notified[c.id] = key;
        store.save();
        notify(o.name || c.name, body, 'skills', c.id);
      } else if (!key && data.notified[c.id]) {
        delete data.notified[c.id];
        store.save();
      }
      await timers.refreshPilot(c).catch(() => {});
      if (pilotalerts.mode(c.id) === 'off') return; // alerts are off for this pilot: skip the extra ESI calls
      if (data.settings.notifyIndustry !== false) await checkIndustry(c, data);
      if (data.settings.notifyPlanets !== false) await checkPlanets(c, data);
      await checkExtraAlerts(c, data);
    } catch { /* surfaced in the UI on next view */ }
  };
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => { while (todo.length) await one(todo.shift()); }));
  await timers.checkIncursions(results.filter(o => o && !pilotalerts.quiet(o.id || o.characterId)), notify, seen).catch(() => {});
  if (win && !win.isDestroyed()) win.webContents.send('overview:update', results);
}

// Quiet hours: local time window, overnight windows allowed (23:00 → 07:00).
function inQuietHours(q, now = new Date()) {
  if (!q || !q.enabled) return false;
  const m = s => { const [h, mm] = String(s).split(':').map(Number); return h * 60 + mm; };
  const cur = now.getHours() * 60 + now.getMinutes(), a = m(q.from), b = m(q.to);
  return a === b ? false : a < b ? cur >= a && cur < b : cur >= a || cur < b;
}
// Alerts inbox: every alert is kept for two days so a missed Windows notification isn't lost.
function logAlert(title, body, category, silenced, pilotId = null) {
  const d = store.get();
  d.alertLog = (d.alertLog || []).filter(a => Date.now() - Date.parse(a.at) < 2 * 86400000);
  const e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), title: String(title), body: String(body || ''), category, pilotId: pilotId || null,
    silenced: silenced ? (silenced === true ? 'quiet' : silenced) : false, read: false };
  d.alertLog.unshift(e); d.alertLog.length = Math.min(d.alertLog.length, 300);
  store.save('alertLog');
  sendWin('alert:new', e);
  return e;
}
/** Raise an alert. pilot (id or name) says which pilot it's about; without it the pilot named at the start
    of the title is used. Pilots set to no alerts, or to "only while logged in" and not logged in, still
    get the alert in the inbox, marked, but no pop-up, phone or spoken alert. */
function notify(title, body, category = 'general', pilot = null) {
  const st = store.get().settings;
  if (st.alertTypes && st.alertTypes[category] === false) return;
  const pilotId = pilotalerts.idFor(pilot, title, body);
  const q = st.quiet;
  const quiet = inQuietHours(q) && !(q.allow || []).includes(category);
  const deliver = reason => {
    logAlert(title, body, category, reason || (quiet ? 'quiet' : false), pilotId);
    if (quiet || reason) return;
    phone.forward(category, title, body);
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body, icon: ICON });
    n.on('click', showWindow);
    n.show();
  };
  if (!pilotId) return deliver(null);
  pilotalerts.check(pilotId).then(r => deliver(r.show ? null : r.reason)).catch(() => deliver(null));
}

// Remember which events we've already announced (kept small).
function seen(data, key) {
  data.seenEvents = data.seenEvents || {};
  if (data.seenEvents[key]) return true;
  data.seenEvents[key] = Date.now();
  const keys = Object.keys(data.seenEvents);
  if (keys.length > 800) keys.sort((a, b) => data.seenEvents[a] - data.seenEvents[b]).slice(0, 200).forEach(k => delete data.seenEvents[k]);
  store.save('seenEvents');
  return false;
}

async function checkIndustry(c, data) {
  if (!data.settings.notifications) return;
  const r = await extra.industryFull(c.id);
  const ready = r.jobs.filter(j => !j.corp && j.status === 'ready');
  const fresh = ready.filter(j => !seen(data, 'job:' + j.jobId));
  if (fresh.length === 1) notify(c.name, `${fresh[0].activity} finished: ${fresh[0].product || fresh[0].blueprint} (${fresh[0].runs} run${fresh[0].runs > 1 ? 's' : ''})`, 'industry', c.id);
  else if (fresh.length > 1) notify(c.name, `${fresh.length} industry jobs are ready to deliver.`, 'industry', c.id);
  const free = r.slots.manufacturing.max - r.slots.manufacturing.used;
  if (ready.length === 0 && free === r.slots.manufacturing.max && r.slots.manufacturing.max > 1) {
    // all manufacturing slots idle: announce once per day
    const day = new Date().toISOString().slice(0, 10);
    if (!seen(data, `idle:${c.id}:${day}`)) notify(c.name, `All ${free} manufacturing slots are idle.`, 'industry', c.id);
  }
}

async function checkPlanets(c, data) {
  if (!data.settings.notifications) return;
  const r = await extra.planets(c.id);
  const soon = Date.now() + 2 * 3.6e6;
  for (const p of r.planets) {
    for (const e of p.extractors) {
      if (!e.expiry) continue;
      const exp = Date.parse(e.expiry);
      if (exp <= soon && !seen(data, `pi:${p.planetId}:${e.expiry}`)) {
        notify(c.name, exp <= Date.now()
          ? `Extractor on ${p.name} has stopped (${e.product}).`
          : `Extractor on ${p.name} stops in under 2 hours (${e.product}).`, 'planets', c.id);
        break;
      }
    }
    piWatchAlerts(c, data, p);
  }
}

/* PI watchdog: storage filling and factories running dry, from the colony simulation.
   Keys include the colony's last update, so an alert clears itself once you fix it in game.
   Up to two reminders, six hours apart, while it stays unfixed. Colonies can be snoozed. */
function piWatchAlerts(c, data, p) {
  const sim = p.sim; if (!sim) return;
  const cfg = piCfg(data.settings);
  if (cfg.enabled === false) return;
  const snooze = (data.settings.piSnooze || {})[p.planetId];
  if (snooze && snooze > Date.now()) return;
  // "It's fine": quiet until the colony changes in game (a new last update)
  const ack = (data.settings.piAck || {})[p.planetId];
  if (ack && ack === sim.lastUpdate) return;
  const hrs = t => Math.max(1, Math.round((t - Date.now()) / 3600000));
  const issues = [];
  const fullAt = sim.storage.fullAt && Date.parse(sim.storage.fullAt);
  if (cfg.full && fullAt && fullAt <= Date.now() + cfg.leadFull * 3600000) issues.push(['full', fullAt <= Date.now() ? `Storage on ${p.name} is full.` : `Storage on ${p.name} fills up in ${hrs(fullAt)} h.`]);
  if (cfg.dry) for (const d of sim.dry) { const at = Date.parse(d.at); if (at <= Date.now() + cfg.leadDry * 3600000) issues.push(['dry:' + d.item, at <= Date.now() ? `Factories on ${p.name} have run out of ${d.item}.` : `Factories on ${p.name} run out of ${d.item} in ${hrs(at)} h.`]); }
  for (const [kind, msg] of issues) {
    const key = `piw:${p.planetId}:${kind}:${sim.lastUpdate}`;
    const ev = data.seenEvents || {};
    if (!seen(data, key)) { notify(c.name, msg, 'planets', c.id); continue; }
    for (let r = 1; r <= cfg.reminders; r++) {
      const prev = ev[r === 1 ? key : key + ':r' + (r - 1)];
      if (ev[key + ':r' + r]) continue;
      if (prev && Date.now() - prev > cfg.remindHours * 3600000) { seen(data, key + ':r' + r); notify(c.name, msg + ' (reminder)', 'planets', c.id); }
      break;
    }
  }
}
/** PI watchdog settings, with older saves (leadHours, reminders: true/false) carried over. */
function piCfg(st) {
  const s = st.piWatch || {};
  const lead = Number(s.leadHours) || 6;
  const rem = typeof s.reminders === 'number' ? s.reminders : s.reminders === false ? 0 : 2;
  return { enabled: s.enabled !== false, full: s.full !== false, dry: s.dry !== false, leadFull: Number(s.leadFull) || lead, leadDry: Number(s.leadDry) || lead, reminders: rem, remindHours: Number(s.remindHours) || 6 };
}
handle('pi:ack', (planetId, lastUpdate) => {
  const s = store.get().settings; s.piAck = s.piAck || {};
  if (lastUpdate) s.piAck[Number(planetId)] = String(lastUpdate); else delete s.piAck[Number(planetId)];
  const keys = Object.keys(s.piAck); if (keys.length > 200) delete s.piAck[keys[0]];
  store.save(); return s.piAck;
});
handle('pi:snooze', (planetId, hours) => {
  const s = store.get().settings; s.piSnooze = s.piSnooze || {};
  const h = Number(hours);
  if (h > 0) s.piSnooze[Number(planetId)] = Date.now() + Math.min(168, h) * 3600000; else delete s.piSnooze[Number(planetId)];
  for (const [k, v] of Object.entries(s.piSnooze)) if (v < Date.now()) delete s.piSnooze[k];
  store.save(); return s.piSnooze;
});
handle('pi:watchCfg', cfg => {
  const s = store.get().settings;
  if (cfg && typeof cfg === 'object') {
    const cur = piCfg(s);
    for (const k of ['enabled', 'full', 'dry']) if (typeof cfg[k] === 'boolean') cur[k] = cfg[k];
    const clamp = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Number(v) || d));
    if (cfg.leadHours !== undefined) cur.leadFull = cur.leadDry = clamp(cfg.leadHours, 1, 72, 6);
    if (cfg.leadFull !== undefined) cur.leadFull = clamp(cfg.leadFull, 1, 72, 6);
    if (cfg.leadDry !== undefined) cur.leadDry = clamp(cfg.leadDry, 1, 72, 6);
    if (cfg.reminders !== undefined) cur.reminders = typeof cfg.reminders === 'boolean' ? (cfg.reminders ? 2 : 0) : Math.max(0, Math.min(10, Math.round(Number(cfg.reminders) || 0)));
    if (cfg.remindHours !== undefined) cur.remindHours = clamp(cfg.remindHours, 1, 48, 6);
    s.piWatch = cur; store.save();
  }
  return { ...piCfg(s), snooze: s.piSnooze || {}, ack: s.piAck || {} };
});

// ---------- Extra alerts: wars, corp apps, contracts, orders ----------

const ALERT_NOTIFS = {
  wars: ['WarDeclared', 'AllWarDeclaredMsg', 'CorpWarDeclaredMsg', 'CorpWarDeclaredV2', 'AllWarDeclaredV2', 'WarAdopted', 'WarInherited', 'WarRetractedByConcord', 'WarHQRemovedFromSpace', 'MercOfferedNegotiationMsg', 'AllyJoinedWarAggressorMsg', 'AllyJoinedWarDefenderMsg'],
  corpApps: ['CorpAppNewMsg', 'CharAppAcceptMsg', 'CharAppRejectMsg', 'CorpAppInvitedMsg', 'CharLeftCorpMsg', 'CorpNewCEOMsg'],
  kills: ['KillReportVictim', 'KillReportFinalBlow']
};
function alertOn(data, key) { const a = data.settings.alerts || {}; return a[key] !== false; }

async function checkExtraAlerts(c, data) {
  if (!data.settings.notifications) return;
  // Notifications feed
  const n = await esi.get(`/characters/${c.id}/notifications/`, c.id).catch(() => null);
  if (n) for (const x of n) {
    if (Date.parse(x.timestamp) < Date.now() - 6 * 3600000) continue;
    for (const [key, types] of Object.entries(ALERT_NOTIFS)) {
      if (!alertOn(data, key) || !types.includes(x.type)) continue;
      if (seen(data, 'notif:' + x.notification_id)) continue;
      notify(c.name, x.type.replace(/([a-z])([A-Z])/g, '$1 $2'), 'corp', c.id);
    }
  }
  // Contracts: new ones assigned to me, and my contracts completing
  if (alertOn(data, 'contracts')) {
    const list = await esi.get(`/characters/${c.id}/contracts/`, c.id).catch(() => null);
    if (list) {
      data.contractState = data.contractState || {};
      const prev = data.contractState[c.id] || null;
      const cur = {};
      for (const k of list) {
        cur[k.contract_id] = k.status;
        if (!prev) continue;
        if (!(k.contract_id in prev) && k.assignee_id === c.id && k.status === 'outstanding') notify(c.name, `New ${k.type.replace(/_/g, ' ')} contract assigned to you${k.title ? ': ' + k.title : ''}`, 'market', c.id);
        else if (prev[k.contract_id] && prev[k.contract_id] !== k.status && k.issuer_id === c.id && /finished|in_progress|rejected|failed/.test(k.status)) notify(c.name, `Contract ${k.title ? '"' + k.title + '" ' : ''}${k.status.replace(/_/g, ' ')}`, 'market', c.id);
      }
      data.contractState[c.id] = cur;
      store.save();
    }
  }
  // Orders: filled or expired since last check
  if (alertOn(data, 'orders')) {
    const open = await esi.get(`/characters/${c.id}/orders/`, c.id).catch(() => null);
    if (open) {
      data.orderState = data.orderState || {};
      const prev = data.orderState[c.id] || null;
      const cur = Object.fromEntries(open.map(o => [o.order_id, { t: o.type_id, v: o.volume_remain }]));
      if (prev) {
        const gone = Object.keys(prev).filter(id => !(id in cur));
        if (gone.length) {
          const hist = await esi.get(`/characters/${c.id}/orders/history/`, c.id).catch(() => []);
          const names = await esi.resolveNames(gone.map(id => prev[id].t), c.id);
          for (const id of gone) {
            const h = hist.find(x => String(x.order_id) === id);
            const state = h ? (h.volume_remain === 0 ? 'filled' : h.state) : 'closed';
            notify(c.name, `Market order ${state}: ${names[prev[id].t] || 'item'}`, 'market', c.id);
          }
        }
        for (const [id, o] of Object.entries(cur)) if (prev[id] && o.v < prev[id].v && !seen(data, `partial:${id}:${o.v}`)) { /* partial fills tracked silently */ }
      }
      data.orderState[c.id] = cur;
      store.save();
    }
  }
}

let lastUndercut = 0;
let lastOrderList = [];
async function checkUndercuts() {
  const data = store.get();
  if (!data.settings.notifications || (data.settings.alerts || {}).undercut === false) return;
  if (Date.now() - lastUndercut < 30 * 60000) return;
  lastUndercut = Date.now();
  const list = await tradetools.myOrders().catch(() => []);
  lastOrderList = list;
  // Orders of pilots set to No alerts are left out (still marked seen, so they don't come back later).
  const beaten = list.filter(o => o.check && o.check.beaten && !seen(data, `uc:${o.order_id}:${o.check.best}`) && !pilotalerts.quiet(o.charId || pilotalerts.idFor(o.charName)));
  if (beaten.length === 1) notify(beaten[0].charName, `${beaten[0].is_buy_order ? 'Outbid' : 'Undercut'} on ${beaten[0].typeName} by ${Math.round(beaten[0].check.by).toLocaleString('en-AU')} ISK`, 'market', beaten[0].charName);
  else if (beaten.length > 1) notify('Market', `${beaten.length} of your orders were undercut or outbid.`, 'market');
}
setInterval(() => checkUndercuts().catch(() => {}), 5 * 60000);

// ---------- Update check ----------

let updateInfo = null;
let updateRelease = null;
const updater = require('./updater');
updater.setListener(st => { if (win && !win.isDestroyed()) win.webContents.send('update:progress', st); });
// Official releases: https://github.com/mrdave80/eve-toolkit/releases. A custom feed in Settings overrides it.
const RELEASES_API = 'https://api.github.com/repos/mrdave80/eve-toolkit/releases/latest';
const RELEASES_PAGE = 'https://github.com/mrdave80/eve-toolkit/releases/latest';
let lastUpdateCheck = null;
async function checkForUpdate() {
  const custom = store.get().settings.updateUrl;
  const url = custom && /^https:\/\//.test(custom) ? custom : RELEASES_API;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'EVE-Toolkit-Desktop', Accept: 'application/vnd.github+json, application/json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) { lastUpdateCheck = { at: Date.now(), ok: false, error: `GitHub answered ${r.status}` }; return updateInfo; }
    const j = await r.json();
    // GitHub release ("tag_name": "v1.8.9") or a simple feed ({ "version": "1.8.9", "url": "...", "notes": "..." })
    const version = String(j.version || j.tag_name || '').replace(/^v/i, '');
    if (!/^\d+\.\d+\.\d+/.test(version) || j.draft || j.prerelease) { lastUpdateCheck = { at: Date.now(), ok: false, error: 'No release found' }; return updateInfo; }
    lastUpdateCheck = { at: Date.now(), ok: true, latest: version };
    if (newerVersion(version, app.getVersion())) {
      const notes = String(j.notes || j.body || '').replace(/\r/g, '').slice(0, 1500);
      updateRelease = j;
      updateInfo = { version, url: j.url && !j.tag_name ? j.url : (j.html_url || RELEASES_PAGE), notes, canInstall: !!updater.assetsFor(j), kind: updater.kind() };
      if (win && !win.isDestroyed()) win.webContents.send('app:update', updateInfo);
      // Quiet updates: download now, install when the app is closed
      if (store.get().settings.autoUpdate && updateInfo.canInstall && !updater.isPrepared()) updater.prepare(j).catch(e => diag.warn('update', 'background download: ' + e.message));
      const d = store.get();
      if (!seen(d, 'update:' + version)) notify('EVE Toolkit update available', `Version ${version} is ready to download.`, 'app');
    }
  } catch (e) { diag.warn('update', e.message); lastUpdateCheck = { at: Date.now(), ok: false, error: e.name === 'TimeoutError' ? 'GitHub didn\u2019t answer in time' : e.message }; }
  return updateInfo;
}
handle('update:check', async () => { await checkForUpdate(); return { current: app.getVersion(), update: updateInfo, ...(lastUpdateCheck || {}) }; });
handle('update:lastCheck', () => ({ current: app.getVersion(), update: updateInfo, ...(lastUpdateCheck || {}) }));
setTimeout(() => checkForUpdate(), 20000);
setInterval(() => checkForUpdate(), 12 * 3600000);

function schedulePolling() {
  clearInterval(pollTimer);
  const mins = Math.max(5, Number(store.get().settings.refreshMinutes) || 15);
  pollTimer = setInterval(() => checkQueues(false), mins * 60 * 1000);
}

// ---------- IPC ----------

function publicCharacters() {
  return store.get().characters.map(c => ({
    id: c.id, name: c.name, needsReauth: !!c.needsReauth,
    missingScopes: auth.scopesFor([]).filter(s => s !== 'publicData' && !(c.scopes || []).includes(s)),
    notShared: Object.keys(auth.SCOPE_GROUPS).filter(g => auth.SCOPE_GROUPS[g].some(s => !(c.scopes || []).includes(s))),
    corpScopes: auth.CORP_SCOPES.filter(s => (c.scopes || []).includes(s)).length,
    isDirector: auth.CORP_SCOPES.some(s => (c.scopes || []).includes(s)),
    canWaypoint: (c.scopes || []).includes('esi-ui.write_waypoint.v1'), canWrite: auth.WRITE_SCOPES.every(x => (c.scopes || []).includes(x)), canSendMail: (c.scopes || []).includes('esi-mail.send_mail.v1'), canSaveFits: (c.scopes || []).includes('esi-fittings.write_fittings.v1'), canRespond: (c.scopes || []).includes('esi-calendar.respond_calendar_events.v1'), canOpenWindow: (c.scopes || []).includes('esi-ui.open_window.v1')
  }));
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { diag.warn('ipc:' + channel, e.message || String(e)); return { ok: false, error: e.message || String(e), status: e.status || 0 }; }
  });
}

handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  os: `${require('os').version ? require('os').version() : 'Windows'} (${require('os').release()})`,
  userData: app.getPath('userData'),
  scopes: auth.SCOPES,
  corpScopes: auth.CORP_SCOPES,
  uiScopes: auth.UI_SCOPES,
  writeScopes: auth.WRITE_SCOPES
}));
handle('settings:get', () => store.get().settings);
// Pilots added before the built-in app signed in with the Client ID in Settings: remember it on each pilot.
app.whenReady().then(() => { try { const d = store.get(); let n = 0; for (const c of d.characters) if (!c.clientId && d.settings.clientId) { c.clientId = d.settings.clientId; n++; } if (n) store.save(); } catch {} });
handle('app:checkUpdate', () => checkForUpdate());
handle('app:updateInfo', () => updateInfo);
handle('update:prepare', async () => { if (!updateRelease) throw new Error('No update to install.'); return updater.prepare(updateRelease); });
handle('update:status', () => updater.status());
handle('update:install', () => {
  const st = updater.status();
  store.get().settings.justUpdated = st.version || null; store.save(); store.saveNow();
  setTimeout(() => { try { updater.install(() => { quitting = true; app.quit(); }); } catch (e) { diag.warn('update', e.message); } }, 150);
  return true;
});
handle('update:justUpdated', () => { const d = store.get(); const v = d.settings.justUpdated; if (!v) return null; delete d.settings.justUpdated; store.save(); return v === app.getVersion() ? v : null; });
handle('settings:set', s => {
  const cur = store.get().settings;
  const next = { ...cur };
  if (typeof s.clientId === 'string') {
    const id = s.clientId.trim();
    if (id && !/^[0-9a-f]{32}$/i.test(id)) throw new Error('That does not look like an EVE Client ID (32 letters and numbers).');
    // Pilots keep refreshing with the app they signed in with, whatever the setting becomes
    if (id !== (cur.clientId || '')) for (const c of store.get().characters) if (!c.clientId) c.clientId = cur.clientId || auth.BUILTIN_CLIENT_ID;
    next.clientId = id;
  }
  if (s.callbackPort !== undefined) {
    const p = Number(s.callbackPort);
    if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Callback port must be between 1024 and 65535.');
    next.callbackPort = p;
  }
  if (typeof s.notifications === 'boolean') next.notifications = s.notifications;
  if (typeof s.uiScopes === 'boolean') next.uiScopes = s.uiScopes;
  if (typeof s.writeScopes === 'boolean') next.writeScopes = s.writeScopes;
  if (s.quiet && typeof s.quiet === 'object') {
    const t = v => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : null);
    next.quiet = { enabled: !!s.quiet.enabled, from: t(s.quiet.from) || '23:00', to: t(s.quiet.to) || '07:00',
      allow: Array.isArray(s.quiet.allow) ? s.quiet.allow.filter(x => ['intel', 'structures', 'attack'].includes(x)) : ['attack'] };
  }
  if (s.pilotGroups && typeof s.pilotGroups === 'object') { next.pilotGroups = {}; for (const [k, v] of Object.entries(s.pilotGroups).slice(0, 500)) { const g = String(v || '').trim().slice(0, 24); if (Number(k) && g) next.pilotGroups[Number(k)] = g; } }
  if (Array.isArray(s.mutedPilots)) next.mutedPilots = s.mutedPilots.map(Number).filter(Boolean).slice(0, 200);
  if (s.pilotAlerts && typeof s.pilotAlerts === 'object') { next.pilotAlerts = {}; for (const [k, v] of Object.entries(s.pilotAlerts).slice(0, 200)) if (Number(k) && pilotalerts.MODES.includes(v)) next.pilotAlerts[Number(k)] = v; next.mutedPilots = []; }
  if (s.speech && typeof s.speech === 'object') {
    const sp = { ...(cur.speech || {}) };
    for (const k of ['enabled', 'intel', 'local', 'spike', 'abyss', 'route', 'attack']) if (typeof s.speech[k] === 'boolean') sp[k] = s.speech[k];
    if (typeof s.speech.voice === 'string') sp.voice = s.speech.voice.slice(0, 200);
    if (s.speech.rate !== undefined) sp.rate = Math.max(0.6, Math.min(1.8, Number(s.speech.rate) || 1));
    if (s.speech.volume !== undefined) sp.volume = Math.max(0.1, Math.min(1, Number(s.speech.volume) || 1));
    next.speech = sp;
  }
  if (typeof s.minimizeToTray === 'boolean') next.minimizeToTray = s.minimizeToTray;
  if (typeof s.autoUpdate === 'boolean') next.autoUpdate = s.autoUpdate;
  if (['fuzzwork', 'esi'].includes(s.priceSource)) next.priceSource = s.priceSource;
  if (typeof s.onboardingDone === 'boolean') next.onboardingDone = s.onboardingDone;
  if (typeof s.usedSearch === 'boolean') next.usedSearch = s.usedSearch;
  if (s.sdeSkipBuild !== undefined) next.sdeSkipBuild = Number(s.sdeSkipBuild) || 0;
  if (typeof s.notifyIndustry === 'boolean') next.notifyIndustry = s.notifyIndustry;
  if (typeof s.notifyPlanets === 'boolean') next.notifyPlanets = s.notifyPlanets;
  if (s.incursionJumps !== undefined) next.incursionJumps = Math.max(1, Math.min(30, Math.round(Number(s.incursionJumps) || 10)));
  if (s.alerts && typeof s.alerts === 'object') next.alerts = { ...(cur.alerts || {}), ...Object.fromEntries(Object.entries(s.alerts).filter(([, v]) => typeof v === 'boolean')) };
  if (typeof s.updateUrl === 'string') { const u = s.updateUrl.trim(); if (u && !/^https:\/\//.test(u)) throw new Error('The update feed must be an https:// address.'); next.updateUrl = u; }
  if (typeof s.streamer === 'boolean') next.streamer = s.streamer;
  if (typeof s.theme === 'string' && /^[a-z0-9-]{1,32}$/.test(s.theme)) next.theme = s.theme;
  if (typeof s.themeAccent === 'string' && (s.themeAccent === '' || /^#[0-9a-fA-F]{6}$/.test(s.themeAccent))) next.themeAccent = s.themeAccent;
  if (typeof s.themeBg === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.themeBg)) { next.themeBg = s.themeBg; if (win && !win.isDestroyed()) win.setBackgroundColor(s.themeBg); }
  if (s.themeAuto && typeof s.themeAuto === 'object') {
    const a = {};
    if (typeof s.themeAuto.enabled === 'boolean') a.enabled = s.themeAuto.enabled;
    for (const k of ['hs', 'ls', 'ns', 'wh', 'pochven']) if (typeof s.themeAuto[k] === 'string' && /^[a-z0-9-]{1,32}$/.test(s.themeAuto[k])) a[k] = s.themeAuto[k];
    next.themeAuto = { ...(cur.themeAuto || {}), ...a };
  }
  if (s.zoom !== undefined) { const z = Number(s.zoom); if ([0.9, 1, 1.1, 1.25].includes(z)) { next.zoom = z; if (win && !win.isDestroyed()) win.webContents.setZoomFactor(z); } }
  if (s.refreshMinutes !== undefined) next.refreshMinutes = Math.max(5, Math.min(240, Number(s.refreshMinutes) || 15));
  store.get().settings = next;
  store.save();
  schedulePolling();
  return next;
});

handle('characters:list', () => publicCharacters());
handle('characters:add', async (corp = false, groups) => {
  const s = store.get().settings;
  const appReg = auth.loginApp(s);
  const { tokens, info } = await auth.login({ clientId: appReg.clientId, port: appReg.port, corp: !!corp, ui: !!s.uiScopes, write: !!s.writeScopes, groups: Array.isArray(groups) ? groups.map(String).filter(g => auth.SCOPE_GROUPS[g]) : undefined });
  const ch = store.upsertCharacter(info.id, info.name, info.scopes, tokens.refresh_token);
  ch.clientId = appReg.clientId; store.save();
  showWindow();
  return publicCharacters();
});
handle('characters:remove', id => { store.removeCharacter(id); return publicCharacters(); });
handle('characters:reorder', ids => {
  const d = store.get();
  d.characters.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  store.save();
  return publicCharacters();
});

handle('esi:status', () => esi.serverStatus());
handle('esi:overview', id => esi.overview(id));
handle('esi:skillqueue', id => esi.skillQueue(id));
handle('esi:skills', id => esi.skills(id));
handle('esi:wallet', id => esi.wallet(id));
handle('esi:mail', id => esi.mailList(id));
handle('esi:mailBody', (id, mailId) => esi.mailBody(id, mailId));
const comms = require('./comms');
handle('comms:send', (charId, m) => comms.send(Number(charId), m || {}));
handle('comms:markRead', (charId, mailId, read) => comms.markRead(Number(charId), mailId, read !== false));
handle('comms:respond', (charId, eventId, response) => comms.respond(Number(charId), eventId, String(response)));
handle('comms:inbox', () => comms.inbox());

// ---------- Asset finder, ore values, EVE client settings ----------
const assetfinder = require('./assetfinder');
handle('assets:search', o => assetfinder.search(o || {}));
handle('assets:consolidate', o => assetfinder.consolidate(o || {}));
handle('ind:ores', o => industry.oreTable(o || {}));
const eveprofiles = require('./eveprofiles');
handle('eveprof:list', async () => {
  const r = eveprofiles.list();
  const ids = r.installs.flatMap(i => i.profiles.flatMap(p => p.chars.map(c => c.id)));
  const names = ids.length ? await esi.safe(() => esi.resolveNames(ids)) : {};
  const mine = new Map((store.get().characters || []).map(c => [c.id, c.name]));
  const labels = store.get().settings.eveAccountLabels || {};
  for (const i of r.installs) for (const p of i.profiles) {
    for (const c of p.chars) { const n = names && !names.__error ? names[c.id] : null; c.name = mine.get(c.id) || (n && (n.name || n)) || `#${c.id}`; c.mine = mine.has(c.id); }
    for (const u of p.users) u.label = labels[u.id] || '';
  }
  return { ...r, running: await eveprofiles.eveRunning() };
});
handle('eveprof:copy', o => eveprofiles.copy(o || {}));
handle('eveprof:backups', () => eveprofiles.backups());
handle('eveprof:restore', (id, force) => eveprofiles.restore(String(id), !!force));
handle('eveprof:label', (id, label) => {
  const s = store.get().settings; s.eveAccountLabels = s.eveAccountLabels || {};
  const v = String(label || '').slice(0, 40).trim();
  if (v) s.eveAccountLabels[Number(id)] = v; else delete s.eveAccountLabels[Number(id)];
  store.save(); return true;
});

// ---------- Backup and restore ----------
const backup = require('./backup');
handle('backup:create', async password => {
  const text = backup.create(password);
  const r = await dialog.showSaveDialog(win, { title: 'Save EVE Toolkit backup', defaultPath: `EVE-Toolkit-backup-${new Date().toISOString().slice(0, 10)}.evetk`, filters: [{ name: 'EVE Toolkit backup', extensions: ['evetk'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text);
  return { file: r.filePath, size: text.length };
});
let pickedBackup = null;
handle('backup:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open EVE Toolkit backup', properties: ['openFile'], filters: [{ name: 'EVE Toolkit backup', extensions: ['evetk', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const st = fs.statSync(r.filePaths[0]); if (st.size > 200 * 1024 * 1024) throw new Error('That file is too big to be a backup.');
  pickedBackup = { file: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
  return { file: pickedBackup.file };
});
handle('backup:describe', password => { if (!pickedBackup) throw new Error('Pick a backup file first.'); return backup.describe(pickedBackup.text, password); });
handle('backup:restore', password => {
  if (!pickedBackup) throw new Error('Pick a backup file first.');
  const r = backup.restore(pickedBackup.text, password);
  pickedBackup = null;
  setTimeout(() => { app.relaunch(); app.exit(0); }, 800);
  return r;
});
handle('esi:contracts', id => esi.contracts(id));
handle('esi:clones', id => esi.clones(id));
handle('esi:industry', id => esi.industry(id));
handle('esi:orders', id => esi.orders(id));
handle('esi:assets', id => esi.assets(id));
handle('esi:training', id => extra.training(id));
handle('esi:industryFull', id => extra.industryFull(id));
handle('esi:blueprints', id => extra.blueprints(id));
handle('esi:planets', id => extra.planets(id));
handle('esi:mining', id => extra.mining(id));
handle('mine:tax', (id, o) => require('./minetax').report(Number(id), o || {}));
handle('mine:build', o => require('./minebuild').plan(o || {}));
handle('mine:payee', (id, name) => require('./minetax').setPayee(Number(id), name));
handle('mine:paid', (id, amount, note) => require('./minetax').markPaid(Number(id), amount, note));
handle('mine:unpay', (id, pid) => require('./minetax').removePayment(Number(id), pid));
setInterval(() => { if (app.isReady()) require('./minetax').trackAll().catch(() => {}); }, 15 * 60000);
setTimeout(() => { if (app.isReady()) require('./minetax').trackAll().catch(() => {}); }, 60000);
handle('esi:research', id => extra.research(id));
handle('esi:loyalty', id => extra.loyalty(id));
handle('esi:ordersFull', id => extra.ordersFull(id));
handle('esi:contractItems', (id, cid) => extra.contractItems(id, cid));
handle('esi:notifications', id => extra.notifications(id));
handle('esi:calendar', id => extra.calendar(id));
handle('esi:corporation', id => extra.corporation(id));
handle('esi:standings', id => extra.standings(id));
handle('esi:contacts', id => extra.contacts(id));
handle('esi:medals', id => extra.medals(id));
handle('esi:fatigue', id => extra.fatigue(id));
handle('esi:killmails', id => extra.killmails(id));
handle('esi:fittings', id => extra.fittings(id));
handle('esi:clearCache', () => { esi.clearCaches(); return true; });
handle('shell:open', url => {
  const uu = store.get().settings.updateUrl;
  if (updateInfo && url === updateInfo.url) return shell.openExternal(url);
  if (uu && url.startsWith(new URL(uu).origin + '/')) return shell.openExternal(url);
  if (!/^https:\/\/(developers\.eveonline\.com|www\.eveonline\.com|support\.eveonline\.com|evewho\.com|zkillboard\.com|discord\.com|support\.discord\.com)\//.test(url)) throw new Error('Blocked link');
  return shell.openExternal(url);
});


// ================= Game data (SDE) =================

sde.setListener(st => { if (win && !win.isDestroyed()) win.webContents.send('sde:status', st); });
handle('sde:info', () => sde.info());
handle('sde:check', () => sde.check());
handle('sde:update', force => sde.update({ force: !!force }));
handle('sde:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import CCP static data zip (JSONL)', filters: [{ name: 'SDE zip', extensions: ['zip'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return sde.importZip(r.filePaths[0]);
});
handle('sde:search', (q, opts) => sde.search(q, opts || {}));
handle('sde:type', id => sde.type(id));
handle('sde:wormholeTypes', () => sde.wormholeTypes());

// ================= Market =================

handle('market:hubs', () => market.HUBS);
handle('market:prices', (ids, hub) => market.prices(ids, hub));
handle('market:book', async (id, hub) => { const b = await market.book(id, hub); const { raw, ...rest } = b; return rest; });
handle('market:history', (id, hub) => market.history(id, hub));
handle('home:attention', refresh => require('./attention').gather({ orders: lastOrderList, directors: directors(), refresh: !!refresh }));
// Daily phone digest (ntfy / Discord) at the time chosen in Settings → Phone alerts.
async function phoneDigest(force) {
  const att = await require('./attention').gather({ orders: lastOrderList, directors: directors(), refresh: true });
  const pilots = store.get().characters.filter(c => !c.needsReauth && !pilotalerts.quiet(c.id));
  let training = 0, wallet = 0;
  for (const c of pilots) { try { const o = await esi.overview(c.id); if (o.queueLength && !o.paused) training++; wallet += o.wallet || 0; } catch {} }
  const fmt = n => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'b' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'm' : String(Math.round(n)));
  return phone.sendDigest(att, { pilots: pilots.length, training, wallet: wallet ? fmt(wallet) : null }, { force: !!force });
}
setInterval(() => { if (app.isReady() && phone.digestDue()) phoneDigest(false).catch(e => diag.warn('digest', e.message)); }, 60000);
handle('phone:digestNow', () => phoneDigest(true));
handle('alerts:list', () => store.get().alertLog || []);
handle('alerts:read', () => { for (const a of store.get().alertLog || []) a.read = true; store.save('alertLog'); return true; });
handle('alerts:clear', () => { store.get().alertLog = []; store.save('alertLog'); return true; });
handle('alerts:pilots', () => pilotalerts.all());
handle('alerts:pilotMode', (id, m) => pilotalerts.set(Number(id), String(m)));
handle('alerts:types', patch => { const st = store.get().settings; st.alertTypes = { ...(st.alertTypes || {}), ...(patch || {}) }; store.save(); return st.alertTypes; });
// Belt tracker: Mining Survey snapshots, kept while the app runs
const beltTracker = (() => {
  const survey = require('./survey');
  let snaps = [];
  return {
    add(text) { const rows = survey.parse(text); if (!rows.length) return null; snaps.push({ at: Date.now(), rows }); if (snaps.length > 200) snaps = snaps.slice(-200); return { rows: rows.length, scans: snaps.length }; },
    get: o => survey.analyse(snaps, o || {}),
    clear() { snaps = []; return true; },
    undo() { snaps.pop(); return snaps.length; }
  };
})();
handle('survey:add', text => { const r = beltTracker.add(text); if (!r) throw new Error('That doesn\u2019t look like the Mining Survey Results window. In game, click in the survey results, press Ctrl+A, then Ctrl+C.'); return r; });
handle('survey:get', o => beltTracker.get(o));
handle('survey:clear', () => beltTracker.clear());
handle('survey:undo', () => beltTracker.undo());
handle('ind:where', async o => { o = o || {}; if (!o.fromName) { const locs = []; for (const c of store.get().characters.filter(x => !x.needsReauth)) { const r = await esi.get(`/characters/${c.id}/location/`, c.id).catch(() => null); if (r) locs.push(r.solar_system_id); } o.from = [...new Set(locs)]; } return require('./wherebuild').find(o); });
const chainwatch = require('./chainwatch');
chainwatch.setNotifier((t, b, c, p) => { if (store.get().settings.notifications !== false) notify(t, b, c, p); }, list => sendWin('wh:chainKill', list));
setTimeout(() => chainwatch.check().catch(() => {}), 60000);
setInterval(() => { if (app.isReady()) chainwatch.check().catch(() => {}); }, 5 * 60000);
handle('wh:overlayChain', systemId => {
  const id = Number(systemId); if (!id) return null;
  const st = wormhole.status();
  const maps = require('./workspace').get().maps || [];
  const m = maps.find(x => x.id === st.mapId && (x.systems || []).some(y => y.id === id)) || maps.find(x => (x.systems || []).some(y => y.id === id));
  if (!m) return null;
  const sys = m.systems.find(y => y.id === id);
  const name = sid => ((m.systems.find(y => y.id === sid) || {}).name) || String(sid);
  const conns = (m.connections || []).filter(c => c.from === id || c.to === id).map(c => { const other = c.from === id ? c.to : c.from; return { to: name(other), type: c.type || (c.gate ? 'Gate' : ''), mass: c.mass || 'stable', eol: !!c.eol, home: other === m.homeId }; });
  const sigs = (sys.sigs || []).filter(x => !x.gone);
  return { map: m.name || 'Map', system: sys.name, label: sys.label || '', cls: sys.cls || sys.class || '', effect: sys.effect || '', statics: sys.statics || [], connections: conns,
    sigs: sigs.length, unscanned: sigs.filter(x => !x.type && !x.name).length, kills: chainwatch.recent().filter(k => k.mapId === m.id).slice(0, 4), tracking: st.active && st.mapId === m.id, isHome: id === m.homeId };
});
handle('wh:chainKills', () => ({ enabled: store.get().settings.whChainKills !== false, kills: chainwatch.recent(), systems: chainwatch.activeSystems().length }));
handle('wh:chainKillsSet', on => { store.get().settings.whChainKills = !!on; store.save(); return !!on; });
handle('wars:list', o => require('./wars').list(o || {}));
// How many of a ship type die: zKillboard's monthly stats, plus the last 7 days (capped at 200 by zKillboard)
handle('market:losses', async typeId => {
  const id = Number(typeId); const { zk } = require('./zkill');
  const [st, week] = await Promise.all([zk(`/stats/shipTypeID/${id}/`, 6 * 3600000).catch(() => null), zk(`/losses/shipTypeID/${id}/pastSeconds/604800/`, 30 * 60000).catch(() => null)]);
  const months = st && st.months ? Object.values(st.months).filter(m => m && m.year).map(m => ({ month: `${m.year}-${String(m.month).padStart(2, '0')}`, lost: m.shipsLost || 0, isk: m.iskLost || 0 })).sort((a, b) => a.month.localeCompare(b.month)).slice(-12) : [];
  const w = Array.isArray(week) ? week : [];
  const byDay = {}; for (const k of w) { const d = k.killmail_time ? k.killmail_time.slice(0, 10) : null; if (d) byDay[d] = (byDay[d] || 0) + 1; }
  return { typeId: id, months, week: w.length, weekCapped: w.length >= 200, perDay: w.length / 7, totalLost: (st && st.shipsLost) || 0 };
});
handle('mine:find', o => require('./minefind').find(o || {}));
handle('mine:minerals', () => require('./minefind').minerals());
handle('haul:locations', async refresh => { const r = await require('./assetfinder').search({ refresh: !!refresh }); return r.groups.map(g => ({ key: g.key, pilot: g.pilot, location: g.location, system: g.system, security: g.security, value: g.value, volume: g.volume, items: g.itemCount })); });
handle('haul:hull', q => require('./haulplan').hull(q));
handle('haul:plan', async o => {
  o = o || {}; let items = [];
  if (o.text) {
    const ap = require('./appraise');
    const parsed = ap.parseItems(String(o.text));
    const a = await ap.appraiseItems(parsed, o.hub || 'Jita');
    items = a.rows.map(r => ({ typeId: r.typeId, name: r.name, qty: r.qty || r.quantity, value: r.sell || 0, volume: r.volume || 0 }));
  } else if (o.locationKey) {
    const r = await require('./assetfinder').search({});
    const g = r.groups.find(x => x.key === o.locationKey);
    if (!g) throw new Error('That hangar is no longer in your assets. Refresh the list.');
    items = g.items.map(i => ({ typeId: i.typeId, name: i.name, qty: i.qty, value: i.value, volume: i.volume }));
  } else throw new Error('Paste items or pick a hangar.');
  return require('./haulplan').plan(items, o);
});
handle('wallet:csv', async (charId, kind) => {
  const wa = require('./walletarchive'); const id = Number(charId);
  const list = kind === 'transactions' ? await wa.transactions(id) : await wa.journal(id);
  const ids = [...new Set(list.flatMap(e => [e.type_id, e.client_id, e.location_id, e.first_party_id, e.second_party_id]).filter(x => x && x < 2147483647))];
  const names = ids.length ? await esi.resolveNames(ids.slice(0, 1000), id).catch(() => ({})) : {};
  return wa.rows(id, kind, names);
});
handle('skills:toBuy', () => require('./skillbuy').list());
handle('muta:calc', o => require('./mutacalc').calc(o || {}));
handle('contracts:search', async o => {
  o = o || {};
  if (o.refresh) for (const c of store.get().characters.filter(x => !x.needsReauth)) await esi.contracts(c.id).catch(() => null);
  await require('./contractarchive').fillItems((p, id) => esi.get(p, id), o.refresh ? 60 : 15).catch(() => 0);
  return require('./contractarchive').search(o);
});
handle('ui:zoom', z => { const f = Math.max(0.6, Math.min(1.8, Number(z) || 1)); if (win && !win.isDestroyed()) win.webContents.setZoomFactor(f); return f; });
handle('mine:list', o => minesites.list(o || {}));
handle('mine:paste', (text, o) => minesites.paste(text, o || {}));
handle('mine:cfg', p => minesites.setCfg(p || {}));
handle('mine:remove', (sys, key) => minesites.remove(sys, key));
handle('corp:extractions', id => corp.extractions(id));
handle('mine:moons', async () => {
  // Every director's moon extractions, with jumps from the nearest pilot
  const out = []; const errors = [];
  for (const dir of directors()) {
    const r = await corp.extractions(dir.id).catch(e => { errors.push({ pilot: dir.name, error: e.message }); return []; });
    for (const e of r) {
      if (out.some(x => x.structureId === e.structureId && x.arrival === e.arrival)) continue;
      const m = e.moonId ? await esi.get(`/universe/moons/${e.moonId}/`).catch(() => null) : null;
      const systemId = m ? m.system_id : null;
      let near = null;
      if (systemId) for (const p of intel.positions()) { const j = intel._jumpsBetween(p.systemId, systemId, 30); if (j !== null && (!near || j < near.jumps)) near = { pilot: p.pilot, jumps: j }; }
      const sy = systemId && sde.ready() ? sde.system(systemId) : null;
      out.push({ ...e, director: dir.name, systemId, system: sy ? sy.name : null, security: sy ? sy.security : null, near });
    }
  }
  return { extractions: out, errors };
});
handle('clipboard:write', text => { clipwatch.ignoreText(String(text)); clipboard.writeText(String(text)); return true; });

// ================= Skill planner =================

async function haveMap(charId) { return (await skillplan.charState(charId)).levels; }
handle('plan:list', charId => skillplan.plans(charId));
handle('plan:save', plan => skillplan.savePlan(plan));
handle('train:ship', (q, ids) => require('./trainnext').forShip(q, ids));
handle('train:suggest', (id, o) => require('./trainnext').suggestions(id, o));
handle('plan:delete', id => skillplan.deletePlan(id));
handle('plan:compute', plan => skillplan.compute(plan));
handle('plan:remap', plan => skillplan.optimiseRemap(plan));
handle('plan:addSkill', async (plan, skillId, level) => { skillplan.addToEntries(plan.entries, skillId, level, await haveMap(plan.charId)); return skillplan.savePlan(plan); });
handle('plan:addType', async (plan, typeId) => { skillplan.addTypeRequirements(plan.entries, typeId, await haveMap(plan.charId)); return skillplan.savePlan(plan); });
handle('plan:import', async (plan, text) => {
  const { entries, unknown } = skillplan.parseText(text);
  const have = await haveMap(plan.charId);
  for (const e of entries) skillplan.addToEntries(plan.entries, e.skillId, e.level, have);
  return { plan: skillplan.savePlan(plan), unknown };
});
// Compare trained skills across pilots, and CSV exports
handle('skills:compare', async ids => {
  const chars = (store.get().characters || []).filter(c => !c.needsReauth && (!ids || !ids.length || ids.map(Number).includes(c.id))).slice(0, 10);
  const pilots = [], all = new Map(), errors = [];
  for (const c of chars) {
    try {
      const s = await esi.skills(c.id);
      const lv = {};
      for (const g of s.groups) for (const k of g.skills) { lv[k.id] = k.level; if (!all.has(k.id)) all.set(k.id, { id: k.id, name: k.name, group: g.name }); }
      pilots.push({ id: c.id, name: c.name, totalSp: s.totalSp, levels: lv });
    } catch (e) { errors.push({ pilot: c.name, error: e.message }); }
  }
  const skills = [...all.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  return { pilots, skills, errors };
});
handle('skills:queuesCsv', async ids => {
  const chars = (store.get().characters || []).filter(c => !c.needsReauth && (!ids || !ids.length || ids.map(Number).includes(c.id)));
  const rows = [['Pilot', 'Position', 'Skill', 'Level', 'Starts', 'Finishes']];
  for (const c of chars) {
    const q = await esi.safe(() => esi.skillQueue(c.id));
    if (!esi.ok(q)) continue;
    for (const e of q.queue) rows.push([c.name, e.queue_position + 1, e.name, e.finished_level, e.start_date || '', e.finish_date || '']);
  }
  return rows;
});
handle('file:saveCsv', async (name, rows) => {
  if (!Array.isArray(rows)) throw new Error('Nothing to save');
  const esc = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t; };
  const text = '﻿' + rows.map(r => r.map(esc).join(',')).join('\r\n');
  const safeName = String(name || 'export').replace(/[^\w .-]/g, '_').slice(0, 80);
  const r = await dialog.showSaveDialog(win, { title: 'Save CSV', defaultPath: path.join(app.getPath('documents'), safeName + '.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text);
  return { file: r.filePath, rows: rows.length };
});
handle('plan:export', plan => { const t = skillplan.exportText(plan.entries); clipboard.writeText(t); return t; });
handle('plan:skills', () => sde.skillsByGroup());
handle('canfly', typeId => skillplan.canFly(typeId, store.get().characters.filter(c => !c.needsReauth).map(c => c.id), workspace.get().audits));

// ================= Industry & trading tools =================

handle('ind:calc', o => industry.calculate(o));
handle('ind:buildVsSell', async (o, x) => buildplan.buildVsSell(await industry.calculate(o), { ...o, ...(x || {}) }));
const buildplan = require('./buildplan');
handle('ind:shopping', async (o, stockOpts) => buildplan.shoppingList(await industry.calculate(o), stockOpts || {}));
handle('ind:whatToBuild', o => buildplan.whatToBuild(o || {}));
handle('ind:split', o => require('./jobsplit').split(o || {}));
handle('ind:bpOffers', o => require('./bargains').blueprintOffers(o || {}));
handle('ind:bpStatus', () => require('./bargains').bpStatus());
handle('ind:invent', o => industry.invention(o));
handle('ind:reprocess', (text, o) => industry.reprocess(appraise.parseItems(text).items, o));
handle('ind:structures', () => ({ structures: industry.STRUCTURES, decryptors: industry.DECRYPTORS }));
handle('ind:pilotSkills', async charId => {
  const s = await esi.get(`/characters/${charId}/skills/`, charId);
  const lv = new Map(s.skills.map(k => [k.skill_id, k.active_skill_level]));
  const by = n => lv.get(sde.typeIdByName(n)) || 0;
  return { industry: by('Industry'), advancedIndustry: by('Advanced Industry'), reactions: by('Reactions'), reprocessing: by('Reprocessing'), efficiency: by('Reprocessing Efficiency'),
    scrapmetal: by('Scrapmetal Processing'), levels: Object.fromEntries(lv) };
});
handle('appraise', (text, hub) => appraise.appraise(text, hub, store.get().priceOverrides || {}));
handle('appraise:killmail', (link, hub) => appraise.killmail(link, hub, store.get().priceOverrides || {}));
handle('appraise:setPrice', (typeId, price) => {
  const d = store.get(); d.priceOverrides = d.priceOverrides || {};
  const id = Number(typeId), v = Number(price);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Bad item');
  if (v > 0 && v < 1e15) d.priceOverrides[id] = v; else delete d.priceOverrides[id];
  store.save(); return true;
});
handle('trade:lp', (corpId, hub) => tradetools.lpStore(corpId, hub));
handle('trade:arbitrage', (names, from, to, tax) => tradetools.arbitrage(names, from, to, tax));
handle('trade:watchlist', () => tradetools.WATCHLIST);
handle('trade:myOrders', () => tradetools.myOrders());

// ================= Navigation =================

handle('nav:systemId', name => sde.systemIdByName(name));
const places = require('./places');
handle('places:search', q => places.search(q));
handle('places:stations', sys => places.stationsIn(sys));
handle('places:favs', () => places.listFavs());
handle('places:addFav', p => places.addFav(p || {}));
handle('places:removeFav', (kind, id) => places.removeFav(String(kind), id));
handle('places:prepare', () => places.prepare());
handle('nav:route', (a, b, o) => nav.route(a, b, o));
handle('nav:jumpsFrom', (from, targets, max) => nav.jumpsFrom(Number(from), Array.isArray(targets) ? targets.slice(0, 5000) : [], Math.min(60, Number(max) || 40)));
handle('couriers:find', o => couriers.find(o || {}));
handle('map:region', (id, o) => livemap.region(id, o || {}));
handle('map:universe', o => livemap.universe(o || {}));
handle('hunt:find', o => hunting.find(o || {}));
handle('wh:residents', q => whresidents.check(q));
handle('diag:report', () => diag.report({ store, sde }));
handle('diag:copy', () => { clipboard.writeText(diag.report({ store, sde })); return true; });
handle('diag:openFolder', () => shell.openPath(path.dirname(diag.logFile())));
let rendererLogs = 0;
handle('diag:log', (level, msg) => { if (rendererLogs++ < 200) diag.log(level === 'error' ? 'error' : 'warn', 'renderer', String(msg).slice(0, 1500)); return true; });
handle('shame:wall', o => shame.wall(o || {}, (i, n, what) => sendWin('shame:progress', { i, n, what })));
handle('overlay:toggle', () => overlay.toggle());
handle('overlay:cfg', () => ({ ...overlay.cfg(), open: overlay.isOpen() }));
handle('overlay:lock', v => overlay.setLocked(v));
handle('overlay:opacity', v => overlay.setOpacity(v));
handle('overlay:setRoute', r => overlay.setRoute(r && Array.isArray(r.path) ? { path: r.path.slice(0, 120).map(p => ({ id: Number(p.id), name: String(p.name), security: Number(p.security), kills: Number(p.kills) || 0, via: p.via || null, hazard: p.hazard || null })), from: String(r.from || ''), to: String(r.to || ''), at: new Date().toISOString() } : null));
handle('overlay:getRoute', () => overlay.getRoute());
let overlayTheme = null;
handle('overlay:theme', t => { if (t && typeof t.id === 'string') { overlayTheme = { id: t.id.slice(0, 40), accent: typeof t.accent === 'string' ? t.accent.slice(0, 9) : null }; overlay.send('overlay:theme', overlayTheme); } return true; });
handle('overlay:getTheme', () => overlayTheme);
handle('overlay:stats', async ids => { const st = await livemap.liveStats(false); return Object.fromEntries((Array.isArray(ids) ? ids : []).slice(0, 200).map(Number).map(id => [id, { ...(st.kills.get(id) || { ship: 0, pod: 0, npc: 0 }), jumps: st.jumps.get(id) || 0 }])); });
handle('pve:ratting', (ids, days) => pve.ratting((Array.isArray(ids) && ids.length ? ids : store.get().characters.filter(c => !c.needsReauth).map(c => c.id)).map(Number), Math.max(1, Math.min(30, Number(days) || 14))));
handle('pve:abyss', () => pve.summary(market.prices));
handle('pve:abyssCfg', p => pve.saveCfg(p || {}));
handle('pve:abyssLoot', (id, text) => pve.setLoot(String(id), String(text || ''), appraise.appraise, market.prices));
handle('pve:abyssUpdate', (id, patch) => pve.update(String(id), patch || {}));
handle('pve:abyssAdd', p => pve.addManual(p || {}));
handle('pve:abyssRemove', id => pve.remove(String(id)));
handle('hunt:deep', (id, h) => hunting.deepCheck(id, h));
handle('bridges:list', () => bridges.list());
handle('bridges:parse', text => bridges.parse(String(text || '')));
handle('bridges:save', (list, mode) => bridges.save(Array.isArray(list) ? list : [], mode === 'add' ? 'add' : 'replace'));
handle('couriers:regions', () => couriers.regions());
handle('nav:routeCheck', (path, o) => routewatch.checkRoute(Array.isArray(path) ? path.map(p => ({ id: Number(p.id), kills: Number(p.kills) || 0 })) : [], o || {}));
handle('nav:jump', (a, b, o) => nav.jumpCompare(a, b, o || {}));
handle('nav:jumpHulls', () => { try { return nav.jumpHulls().map(h => ({ id: h.id, name: h.name, group: h.group, range: h.range, fuel: h.fuel, perLy: h.perLy, jf: h.jf })); } catch { return []; } });
handle('nav:jumpPilot', id => nav.pilotJumpInfo(Number(id)));
handle('nav:range', (n, ly) => nav.systemsInRange(n, ly));
handle('nav:universe', () => nav.universe());
handle('nav:ships', () => Object.keys(nav.SHIPS));
handle('nav:pilotLocations', async () => {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    const r = await esi.get(`/characters/${c.id}/location/`, c.id).catch(() => null);
    if (r) { const sy = sde.ready() ? sde.system(r.solar_system_id) : null; out.push({ id: c.id, name: c.name, systemId: r.solar_system_id, system: sy ? sy.name : null, security: sy ? sy.security : null, whClass: sy ? sy.whClass : null, region: sy ? sy.region : null, regionId: sy ? sy.regionId : null }); }
  }
  return out;
});

// ================= Intel =================

minesites.setPositions(() => intel.positions().filter(p => intel.alertable(p.pilot)), (a, b, max) => intel._jumpsBetween(a, b, max));
minesites.setNotifier((title, body, x) => { sendWin('mine:new', x); if (store.get().settings.notifications !== false) notify(title, body, 'intel', x && x.nearPilot ? x.nearPilot : 0); });
// Wormhole collapses from the game log, while the wormhole mapper is tracking pilots
intel.setGameLogWanted(() => wormhole.status().active);
setInterval(() => { if (wormhole.status().active && !intel.running()) intel.tickGameLogs(); }, 2000);
function onCollapse(data) {
  const st = wormhole.status();
  const c = store.get().characters.find(x => x.name === data.who);
  const systemId = c ? st.positions[c.id] : null;
  let m = null; try { m = (require('./workspace').get().maps || []).find(x => x.id === st.mapId); } catch {}
  const sys = m && systemId ? (m.systems || []).find(x => x.id === systemId) : null;
  const conns = m && systemId ? (m.connections || []).filter(x => !x.gate && (x.from === systemId || x.to === systemId)).map(x => { const other = x.from === systemId ? x.to : x.from; const o = (m.systems || []).find(y => y.id === other); return { id: x.id, to: other, toName: o ? o.name : String(other), type: x.type || '', sig: x.sigFrom || '' }; }) : [];
  const e = { who: data.who, line: data.line, mapId: st.mapId, systemId, system: sys ? sys.name : null, connections: conns };
  sendWin('wh:collapse', e);
  notify('Wormhole collapsed', `${data.who}${sys ? ' in ' + sys.name : ''}: ${data.line}`.slice(0, 200), 'wormhole', data.who);
}
intel.setListener((ch, data) => {
  if (ch === 'wh:collapse') return onCollapse(data);
  if (win && !win.isDestroyed()) win.webContents.send(ch, data);
  overlay.send(ch, data);
  const canNotify = intel.cfg().notify && Notification.isSupported();
  if (ch === 'intel:report' && data.alert && canNotify) {
    const t = data.top;
    const threat = t ? ` · ${t.name}: ${(t.zoneScore || t).level} threat${t.flags && t.flags[0] ? ', ' + t.flags[0].label.toLowerCase() : ''}` : '';
    notify(`Intel: ${data.closest.name} (${data.closest.near.jumps} jump${data.closest.near.jumps === 1 ? '' : 's'} from ${data.closest.near.pilot})${threat}`, `${data.who}: ${data.text}`.slice(0, 200), 'intel', data.closest.near.pilot);
  }
  if (ch === 'combat:attack') notify(`${data.who} is under attack`, `${data.attacker}${data.weapon ? ' with ' + data.weapon : ''}: ${data.amount} damage`, 'attack', data.who);
  if (ch === 'intel:local' && data.alert && canNotify) {
    const f = data.pilot.flags && data.pilot.flags.length ? ` (${data.pilot.flags.slice(0, 2).map(x => x.label.toLowerCase()).join(', ')})` : '';
    notify(`${data.level} threat in Local${data.system ? ' ' + data.system : ''}`, `${data.pilot.name}${f} is in Local with ${data.listener || 'your pilot'}.`, 'intel', data.listener || undefined);
  }
  if (ch === 'intel:spike' && canNotify) {
    const hs = data.zone === 'hs';
    notify(hs ? `Possible ganking in ${data.system}` : `Kill spike in ${data.system}`,
      `${data.shipKills} ships destroyed there in the last hour, ${data.near.jumps} jump${data.near.jumps === 1 ? '' : 's'} from ${data.near.pilot}.${hs ? ' Watch for gank fleets on gates and undocks.' : ''}`, 'intel', data.near.pilot);
  }
});
handle('intel:config', () => ({ ...intel.cfg(), root: intel.logsRoot(), channelsSeen: intel.channelsSeen() }));
handle('intel:setConfig', c => {
  const cur = store.get().settings.intel || {};
  const next = { ...cur };
  if (Array.isArray(c.channels)) next.channels = c.channels.map(String).slice(0, 20);
  for (const k of ['enabled', 'sound', 'notify', 'combat', 'grade', 'spike', 'clipboard']) if (typeof c[k] === 'boolean') next[k] = c[k];
  if (['off', 'players', 'all'].includes(c.attackAlert)) next.attackAlert = c.attackAlert;
  if (['off', 'Moderate', 'High', 'Extreme'].includes(c.localThreat)) next.localThreat = c.localThreat;
  if (c.spikeJumps !== undefined) next.spikeJumps = Math.max(0, Math.min(6, Number(c.spikeJumps) || 2));
  if (c.spikeHs !== undefined) next.spikeHs = Math.max(1, Math.min(50, Number(c.spikeHs) || 3));
  if (c.spikeLow !== undefined) next.spikeLow = Math.max(1, Math.min(100, Number(c.spikeLow) || 5));
  if (c.jumps !== undefined) next.jumps = Math.max(0, Math.min(20, Number(c.jumps) || 5));
  if (typeof c.folder === 'string') next.folder = c.folder.trim();
  store.get().settings.intel = next; store.save();
  intel.restartIfEnabled();
  syncClipwatch();
  return { ...intel.cfg(), root: intel.logsRoot(), channelsSeen: intel.channelsSeen() };
});
handle('intel:pickFolder', async () => { const r = await dialog.showOpenDialog(win, { title: 'EVE logs folder (contains Chatlogs and Gamelogs)', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
handle('intel:reports', () => ({ reports: intel.reports(), pilots: intel.positions(), spikes: intel.spikes(), local: intel.localEvents() }));
handle('intel:checkSpikes', async () => { await intel.checkSpikes(); return intel.spikes(); });

// ================= Pilot intel =================
handle('pilot:profile', (q, opts) => pilotintel.profile(q, opts || {}));
const explore = require('./explore');
handle('explore:get', () => explore.summary());
handle('explore:add', o => explore.addSite(o || {}, store.get().priceOverrides || {}));
handle('explore:remove', id => explore.removeSite(String(id)));
handle('explore:start', name => explore.startRun(name));
handle('explore:stop', () => explore.stopRun());
handle('explore:price', p => explore.setPrice(String(p)));
handle('explore:clear', () => explore.clear());
handle('pilot:likelyFits', id => require('./likelyfits').likely(Number(id)));
handle('pilot:quickMany', pilots => pilotintel.quickMany(Array.isArray(pilots) ? pilots : [], (i, n) => { if (win && !win.isDestroyed()) win.webContents.send('pilot:progress', { i, n }); }));
handle('pilot:watch', (id, name, tag, note) => {
  if (!Number.isInteger(Number(id))) throw new Error('Bad pilot id');
  if (tag && !['hostile', 'ganker', 'friendly', 'note'].includes(tag)) throw new Error('Bad tag');
  return pilotintel.setWatch(Number(id), String(name || ''), tag || null, note);
});
handle('pilot:watchlist', () => pilotintel.watch());
handle('pilot:recent', () => pilotintel.recent());
handle('pilot:vet', (q, directorId) => pilotintel.vet(q, { directorId }));

// ================= Clipboard watcher (Local / d-scan) =================
const sendWin = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };
const away = () => !win || win.isDestroyed() || !win.isFocused();
async function onClip(kind, text) {
  if (kind === 'survey') { const r = beltTracker.add(text); if (r) sendWin('survey:new', r); return; }
  if (kind === 'probe') {
    if (!sde.ready() || !minesites.parseScan(text).length) return;
    const r = await minesites.paste(text).catch(() => null);
    if (r) sendWin('mine:scan', r);
    return;
  }
  if (kind === 'dscan') {
    if (!sde.ready()) return;
    const d = intel.analyseDscan(text);
    if (!d.total) return;
    sendWin('clip:dscan', { text, data: d });
    if (away() && intel.cfg().notify) {
      const top = (d.types || []).filter(t => t.category === 'Ship').slice(0, 3).map(t => `${t.count}× ${t.type}`).join(', ');
      notify(`D-scan: ${d.ships} ship${d.ships === 1 ? '' : 's'}${d.onGridShips ? `, ${d.onGridShips} on grid` : ''}`, top || `${d.total} objects`, 'intel');
    }
    return;
  }
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const d = await intel.analyseLocal(text);
  if (d.total < Math.max(2, Math.ceil(lines.length * 0.6))) return; // probably not a Local list
  sendWin('clip:local', { text, data: d, grades: null });
  const list = d.pilots.filter(p => !p.mine && !(p.standing > 0)).map(p => ({ id: p.id, name: p.name }));
  const grades = intel.cfg().grade === false ? {} : await pilotintel.quickMany(list.slice(0, 50), (i, n) => sendWin('pilot:progress', { i, n }));
  sendWin('clip:local', { text, data: d, grades });
  const vals = Object.values(grades);
  const bad = vals.filter(g => g.level === 'Extreme' || g.level === 'High');
  const gankers = vals.filter(g => g.flags.some(f => f.id === 'ganker')).length;
  const drops = vals.filter(g => g.flags.some(f => ['hotdrop', 'cyno', 'blops'].includes(f.id))).length;
  if (away() && intel.cfg().notify && (d.hostiles || bad.length || gankers || drops)) {
    notify(`Local: ${d.total} pilots, ${d.hostiles} red${bad.length ? `, ${bad.length} high threat` : ''}`,
      [bad.slice(0, 3).map(g => `${g.name} (${g.level})`).join(', '), gankers ? `${gankers} ganker${gankers > 1 ? 's' : ''}` : '', drops ? `${drops} hotdrop/cyno` : ''].filter(Boolean).join(' · '), 'intel');
  }
}
function syncClipwatch() { if (intel.cfg().clipboard) { if (!clipwatch.running()) clipwatch.start(onClip); } else clipwatch.stop(); }

// ================= In-game control (ESI UI) =================
function uiPilot(id, scope) {
  const c = store.get().characters.find(x => x.id === Number(id));
  if (!c) throw new Error('Unknown pilot.');
  if (!(c.scopes || []).includes(scope)) throw new Error(`${c.name} hasn't allowed in-game control. Turn it on under Settings → In-game control, then re-authorise ${c.name}.`);
  return c;
}
handle('ui:pilots', async () => {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    const scopes = c.scopes || [];
    const r = await esi.get(`/characters/${c.id}/online/`, c.id).catch(() => null);
    out.push({ id: c.id, name: c.name, online: !!(r && r.online), canWaypoint: scopes.includes('esi-ui.write_waypoint.v1'), canOpenWindow: scopes.includes('esi-ui.open_window.v1') });
  }
  return out.sort((a, b) => (b.online - a.online) || (b.canWaypoint - a.canWaypoint));
});
// ================= Achievements: visited systems and tours =================
const visits = require('./visits');
const achievements = require('./achievements');
handle('ach:progress', who => achievements.progress(String(who || '*')));
// Achievement score and the title each pilot shows in game (public character info, compatibility date 2026-06-09)
handle('ach:scores', async () => Promise.all((store.get().characters || []).map(async c => {
  try { const p = await esi.get(`/characters/${c.id}/`); return { id: c.id, name: c.name, score: typeof p.achievement_score === 'number' ? p.achievement_score : null, title: p.character_title_id ? sde.charTitle(p.character_title_id) : null }; }
  catch { return { id: c.id, name: c.name, score: null, title: null }; }
})));
handle('ach:scan', async full => visits.scan({ recentOnly: !full, onProgress: p => sendWin('ach:scanProgress', p) }));
handle('ach:mark', (who, systemId, on) => { visits.mark(String(who), Number(systemId), !!on); return achievements.progress(String(who)); });
handle('ach:targets', (key, who) => achievements.targetsFor(String(key), String(who || '*')).map(id => { const s = sde.system(id); return { id, name: s.name, region: s.region, security: s.security }; }));
handle('ach:tour', o => achievements.planTour({ ...(o || {}), from: Number(o && o.from) || (o && o.from), who: String((o && o.who) || '*') }));
/** Where each pilot is now (ESI), for starting a tour. */
handle('ach:locations', async () => {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    const r = await esi.get(`/characters/${c.id}/location/`, c.id).catch(() => null);
    if (r && r.solar_system_id) { const s = sde.system(r.solar_system_id); visits.record(c.name, r.solar_system_id); out.push({ id: c.id, name: c.name, systemId: r.solar_system_id, system: s ? s.name : String(r.solar_system_id), security: s ? s.security : null }); }
  }
  visits.flush();
  return out;
});
setTimeout(() => { try { visits.start(); } catch {} }, 20000);

// ---------- Money tools: sell plan, fleet loot split, live mining ----------
const moneytools = require('./moneytools');
const livemine = require('./livemine');
handle('money:sellPlan', (text, o) => moneytools.sellPlan(String(text || ''), o || {}));
handle('money:lootSplit', o => moneytools.lootSplit(o || {}));
handle('money:fleets', () => moneytools.trackedFleets());
handle('lmine:start', o => livemine.start(o || {}));
handle('lmine:stop', () => livemine.stop());
handle('lmine:reset', () => livemine.reset());
handle('lmine:snapshot', async () => { await livemine.refreshPrices(); return livemine.snapshot(); });
let mineSent = 0;
setInterval(() => {
  if (!livemine.running()) return;
  const changed = livemine.tick(path.join(intel.logsRoot(), 'Gamelogs'));
  if (changed || Date.now() - mineSent > 15000) { mineSent = Date.now(); livemine.refreshPrices().then(() => sendWin('lmine:live', livemine.snapshot())).catch(() => {}); }
}, 3000);

// ---------- Haulers, jump freighters, blue loot, PI templates, corp finder, combat sim ----------
const haulers = require('./haulers');
handle('haul:loop', o => haulers.loop(o || {}));
handle('haul:courier', (a, b, o) => haulers.courierPrice(a, b, o || {}));
handle('haul:couriersOnRoute', (a, b, o) => haulers.couriersOnRoute(a, b, o || {}));
handle('haul:cyno', ids => haulers.cynoCheck(Array.isArray(ids) ? ids.slice(0, 30) : []));
handle('haul:rally', () => haulers.rallyPoints());
handle('haul:rallySet', (name, sys, note) => haulers.setRally(String(name || ''), String(sys || ''), note));
handle('haul:rallyRemove', name => haulers.removeRally(String(name)));
handle('haul:blueLoot', (from, o) => haulers.blueLoot(from, o || {}));
const pitemplates = require('./pitemplates');
async function allColonies() {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth && (x.scopes || []).includes('esi-planets.manage_planets.v1'))) {
    try { const r = await extra.planets(c.id); for (const p of r.planets) out.push({ ...p, pilot: c.name, charId: c.id }); } catch {}
  }
  return out;
}
handle('pit:list', () => pitemplates.list());
handle('pit:colonies', async () => { const cols = await allColonies(); return { colonies: cols.map(p => ({ charId: p.charId, pilot: p.pilot, planetId: p.planetId, name: p.name, type: p.type, system: p.system })), check: pitemplates.check(cols) }; });
handle('pit:save', async (charId, planetId, name) => { const cols = await allColonies(); const p = cols.find(x => x.charId === Number(charId) && x.planetId === Number(planetId)); if (!p) throw new Error('That colony wasn’t found.'); return pitemplates.save(p, name); });
handle('pit:remove', id => pitemplates.remove(String(id)));
handle('pit:checklist', id => { const t = pitemplates.list().find(x => x.id === String(id)); if (!t) throw new Error('No such template.'); return pitemplates.checklist(t); });
handle('corp:find', o => require('./corpfinder').find(o || {}));
handle('sim:run', (a, b, o) => require('./combatsim').simulate(a || {}, b || {}, o || {}));

// ---------- Military campaigns and raidable skyhooks ----------
const campaigns = require('./campaigns');
handle('camp:overview', () => campaigns.overview());
handle('camp:skyhooks', () => campaigns.raidableSkyhooks());
handle('camp:cfg', cfg => {
  const s = store.get().settings; const cur = { newObjective: true, skyhooks: false, skyhookJumps: 5, ...(s.campaignAlerts || {}) };
  if (cfg && typeof cfg === 'object') {
    for (const k of ['newObjective', 'skyhooks']) if (typeof cfg[k] === 'boolean') cur[k] = cfg[k];
    if (cfg.skyhookJumps !== undefined) cur.skyhookJumps = Math.max(0, Math.min(30, Math.round(Number(cfg.skyhookJumps) || 0)));
    s.campaignAlerts = cur; store.save();
  }
  return cur;
});
async function campaignAlerts() {
  const st = store.get().settings; if (!st.notifications) return;
  const cfg = { newObjective: true, skyhooks: false, skyhookJumps: 5, ...(st.campaignAlerts || {}) };
  if (cfg.newObjective) {
    const fresh = await campaigns.checkNew();
    if (fresh.length === 1) notify('New campaign objective', `${fresh[0].campaign}: ${fresh[0].title}. ${fresh[0].how}${fresh[0].corp ? ' for ' + fresh[0].corp : ''}.`, 'campaigns');
    else if (fresh.length > 1) notify('New campaign objectives', `${fresh.length} new objectives: ${fresh.slice(0, 3).map(o => o.title).join(', ')}${fresh.length > 3 ? '…' : ''}`, 'campaigns');
  }
  if (cfg.skyhooks) {
    const open = (await campaigns.raidableSkyhooks()).filter(s => s.open);
    const data = store.get();
    for (const s of open) {
      const near = intel.nearest ? intel.nearest(s.systemId, cfg.skyhookJumps) : null;
      if (!near) continue;
      if (seen(data, `sky:${s.planetId}:${s.start}`)) continue;
      notify(near.pilot || 'Skyhook open', `${s.planet || 'A skyhook'} in ${s.system} can be raided until ${new Date(s.end).toISOString().slice(11, 16)} EVE (${near.jumps} jumps from ${near.pilot}).`, 'campaigns', near.pilot);
    }
  }
}
setTimeout(() => campaignAlerts().catch(e => diag.warn('campaigns', e.message)), 90000);
setInterval(() => { if (app.isReady()) campaignAlerts().catch(e => diag.warn('campaigns', e.message)); }, 20 * 60000);
handle('ui:waypoints', async (charId, systemIds) => {
  const c = uiPilot(charId, 'esi-ui.write_waypoint.v1');
  const ids = (Array.isArray(systemIds) ? systemIds : []).map(Number).filter(Number.isInteger).slice(0, 60);
  if (!ids.length) throw new Error('No systems to send.');
  for (let i = 0; i < ids.length; i++) {
    await esi.rawRequest(`/ui/autopilot/waypoint/?add_to_beginning=false&clear_other_waypoints=${i === 0}&destination_id=${ids[i]}`, { charId: c.id, method: 'POST' });
  }
  return { sent: ids.length, pilot: c.name };
});
handle('ui:open', async (charId, kind, id) => {
  const c = uiPilot(charId, 'esi-ui.open_window.v1');
  const n = Number(id);
  if (!Number.isInteger(n)) throw new Error('Bad id');
  const path = { contract: `/ui/openwindow/contract/?contract_id=${n}`, info: `/ui/openwindow/information/?target_id=${n}`, market: `/ui/openwindow/marketdetails/?type_id=${n}` }[kind];
  if (!path) throw new Error('Unknown window');
  await esi.rawRequest(path, { charId: c.id, method: 'POST' });
  return { pilot: c.name };
});
// Hotkey for stepping through outbid orders while EVE has focus
const ORDER_KEY = 'Control+Alt+N';
handle('orders:hotkey', on => {
  const { globalShortcut } = require('electron');
  if (globalShortcut.isRegistered(ORDER_KEY)) globalShortcut.unregister(ORDER_KEY);
  if (!on) return false;
  const ok = globalShortcut.register(ORDER_KEY, () => { if (win && !win.isDestroyed()) win.webContents.send('orders:next'); });
  if (!ok) throw new Error('Ctrl+Alt+N is taken by another program.');
  return true;
});
handle('ui:mail', async (charId, recipientId, subject, body) => {
  const c = uiPilot(charId, 'esi-ui.open_window.v1');
  await esi.rawRequest('/ui/openwindow/newmail/', { charId: c.id, method: 'POST', body: { recipients: [Number(recipientId)], subject: String(subject || '').slice(0, 1000), body: String(body || '').slice(0, 10000) } });
  return { pilot: c.name };
});

// ================= Phone alerts =================
handle('phone:get', () => ({ ...phone.cfg(), categoryLabels: phone.CATEGORIES }));
handle('phone:save', c => phone.save(c || {}));
handle('phone:test', c => phone.test(c || {}));
handle('intel:local', text => intel.analyseLocal(text));
handle('intel:zkill', ids => intel.zkillStats(ids));
handle('intel:dscan', text => intel.analyseDscan(text));
handle('intel:resetCombat', () => intel.resetCombat());

// ================= Corp extras: moon tax, buyback, alts, sync =================

handle('corp:moonTax', (id, from, to, rate) => corp.moonTax(id, from, to, rate));
handle('corp:checkInvoices', async (id, division) => {
  const w = workspace.get();
  const updated = await corp.checkInvoicePayments(id, w.invoices.filter(i => i.status !== 'paid'), division);
  let paid = 0;
  for (const u of updated) { if (u.status === 'paid') paid++; workspace.upsert('invoices', u); }
  return { checked: updated.length, paid };
});
async function buybackQuote(text) {
  const r = workspace.get().buybackRules;
  const a = await appraise.appraise(text, 'Jita');
  let total = 0;
  const rows = a.rows.map(x => {
    const pctv = r.categories[x.category] ?? r.percent;
    const offer = (x.unitBuy || 0) * x.qty * pctv / 100;
    total += offer;
    return { ...x, percent: pctv, offer };
  });
  return { rows, unknown: a.unknown, total, jitaBuy: a.totals.buy, jitaSell: a.totals.sell, volume: a.totals.volume };
}
handle('buyback:quote', text => buybackQuote(text));
handle('buyback:rules', () => workspace.get().buybackRules);
handle('buyback:setRules', r => workspace.setBuybackRules(r));
handle('buyback:contracts', async id => {
  const list = await corp.buybackContracts(id);
  const out = [];
  for (const c of list) {
    const text = c.items.map(i => `${(sde.type(i.typeId) || {}).name}\t${i.qty}`).join('\n');
    const q = c.items.length ? await buybackQuote(text) : { total: 0, rows: [] };
    out.push({ ...c, quote: q.total, verdict: !c.items.length ? 'empty' : c.price <= q.total * 1.005 ? 'ok' : 'over', diff: c.price - q.total });
  }
  return out;
});
handle('ws:setAlt', (charId, mainId) => workspace.setAlt(charId, mainId));
handle('ws:sync', () => workspace.get().sync);
handle('ws:setSyncFolder', async pick => {
  let folder = '';
  if (pick) { const r = await dialog.showOpenDialog(win, { title: 'Shared folder (OneDrive, Dropbox, Google Drive or network share)', properties: ['openDirectory', 'createDirectory'] }); if (r.canceled) return workspace.get().sync; folder = r.filePaths[0]; }
  return workspace.setSyncFolder(folder);
});
handle('ws:syncNow', () => { const n = workspace.pullSync(); workspace.writeSyncFile(); return { merged: n, sync: workspace.get().sync }; });
setInterval(() => { try { if (workspace.get().sync.folder && workspace.pullSync() > 0 && win && !win.isDestroyed()) win.webContents.send('ws:synced', true); } catch {} }, 60000);

// ================= Finance =================

handle('fin:snapshot', () => finance.snapshot(true));
handle('fin:history', () => finance.history());
handle('fin:income', (ids, days) => finance.income(ids && ids.length ? ids : store.get().characters.filter(c => !c.needsReauth).map(c => c.id), days || 30));
setTimeout(() => finance.snapshot(false).catch(() => {}), 60000);
setInterval(() => finance.snapshot(false).catch(() => {}), 6 * 3600000);
// Daily reset, monthly track, EVE news and Tranquility status.
setInterval(() => { if (app.isReady() && store.get().settings.notifications) daily.tick(notify).catch(() => {}); }, 60000);
setInterval(() => { if (app.isReady()) { try { timers.tick(notify); } catch {} } }, 60000);
handle('wh:info', q => whinfo.info(q));
const agents = require('./agents');
handle('agents:options', () => agents.options());
handle('agents:find', o => agents.find(o || {}));
handle('agents:lpFor', (item, from) => agents.lpFor(item, from));
handle('hunt:camps', o => require('./hunting').camps(o || {}));
handle('sys:intel', (q, hours, refresh, max) => require('./sysintel').report(q, hours, { refresh: !!refresh, max: Number(max) || undefined }));
handle('sys:activity', id => syscard.activity(id));
handle('sys:card', q => syscard.card(q));
// ---------- Price alerts ----------
const iskShort = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'b' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'm' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : n.toFixed(2);
async function checkPrices() {
  const r = await pricewatch.check();
  for (const a of r.alerts) {
    const line = a.dir === 'below' ? a.row.below : a.row.above;
    notify(`${a.row.name} ${a.dir === 'below' ? 'dropped' : 'rose'} to ${iskShort(a.price)}`, `${a.row.hub} ${a.row.side} price is ${a.dir} your ${iskShort(line)} alert.${a.row.note ? ' ' + a.row.note : ''}`, 'prices');
  }
  if (win && !win.isDestroyed()) win.webContents.send('pw:update', r.rows);
  return r.rows;
}
handle('pw:list', () => pricewatch.status());
handle('pw:add', p => { const row = pricewatch.add(p || {}); checkPrices().catch(() => {}); return row; });
handle('pw:update', (id, p) => pricewatch.update(String(id), p || {}));
handle('pw:remove', id => pricewatch.remove(String(id)));
handle('pw:check', () => checkPrices());
setInterval(() => { if ((store.get().priceWatch || []).length) checkPrices().catch(e => diag.warn('prices', e.message)); }, 15 * 60000);
setTimeout(() => { if ((store.get().priceWatch || []).length) checkPrices().catch(() => {}); }, 45000);
handle('trade:report', o => trade.report(o || {}));
handle('trade:station', o => require('./stationtrade').scan(o || {}));
handle('trade:stationStatus', () => require('./stationtrade').status());
handle('trade:fees', id => require('./stationtrade').feesFor(id));
handle('trade:exclude', (kind, id, on) => trade.setExclude(kind, id, on));
handle('items:search', q => items.search(String(q || '')));
handle('items:info', id => items.info(Number(id)));
handle('charvalue', () => charvalue.value());
handle('bargains:scan', o => bargains.scan(o || {}));
handle('pi:nearby', o => planets.nearby(o || {}));
const fitengine = require('./fitengine');
fitengine.setListener(st => { if (win && !win.isDestroyed()) win.webContents.send('fit:engine', st); });
handle('fit:engineStatus', () => fitengine.status());
handle('fit:engineUpdate', () => fitengine.ensureData({ force: true }));
handle('fit:fromEsi', f => fitengine.eftFromEsi(f || {}));
handle('fit:fromKillmail', id => fitengine.eftFromKillmail(id));
handle('fit:saveToGame', async (charId, eft, name, description) => {
  const c = store.get().characters.find(x => x.id === Number(charId));
  if (!c) throw new Error('Unknown pilot.');
  if (!(c.scopes || []).includes('esi-fittings.write_fittings.v1')) throw new Error(`${c.name} hasn't allowed saving fits yet. Turn on Sending in Settings → In-game control, then re-authorise.`);
  const body = await fitengine.toEsiFitting(fitcheck.parse(String(eft || '')), name, description);
  const r = await esi.rawRequest(`/characters/${c.id}/fittings/`, { charId: c.id, method: 'POST', body });
  return { pilot: c.name, fittingId: r.body && r.body.fitting_id };
});
handle('fit:check', text => fitcheck.check(String(text || ''), { audits: workspace.get().audits }));
handle('moon:value', (text, o) => moonscan.value(String(text || ''), o || {}));
// Keep the trade ledger growing past ESI's 30 days even when the page isn't opened.
setInterval(() => { const d = store.get(); if (app.isReady() && d.characters.length) trade.sync(d.characters.filter(c => !c.needsReauth).map(c => c.id)).catch(() => {}); }, 6 * 3600000);
handle('farm:calc', () => farm.farm());
handle('farm:save', c => farm.saveFarm(c || {}));
handle('farm:insurance', names => farm.insurance(Array.isArray(names) ? names : []));
handle('daily:status', () => daily.status());
handle('daily:done', (charId, done) => daily.setDone(charId, !!done));
handle('daily:allDone', done => daily.setAllDone(!!done));
handle('daily:track', (charId, on) => daily.setTrack(charId, !!on));
handle('daily:setGoals', ids => daily.setGoals(ids));
handle('daily:tickGoal', (charId, goalId, on) => daily.tickGoal(charId, String(goalId), !!on));
handle('daily:save', cfg => daily.save(cfg || {}));
handle('daily:news', async () => { await daily.fetchNews(true); return daily.status(); });

// ================= Doctrines =================

handle('fitlib:list', () => require('./fitlib').list());
// Site Check: is a fit suitable for a combat site?
handle('site:names', () => require('./sitecheck').names());
handle('site:check', async o => {
  o = o || {};
  const sc = require('./sitecheck');
  const site = sc.parseSite(String(o.site || ''));
  const fit = await fitcheck.check(String(o.eft || ''), { audits: workspace.get().audits });
  const charId = Number(o.charId) || null;
  return { site, fit: { ship: fit.ship, name: fit.name, shipTypeId: fit.shipTypeId, eft: fit.eft, unknown: fit.unknown }, statsFor: charId && fit.engine.pilots[charId] ? charId : null,
    pilots: fit.pilots.map(p => ({ id: p.id, name: p.name, canFly: p.canFly, minutes: p.minutes, hasStats: !!fit.engine.pilots[p.id] })), ...sc.evaluate(site, fit, charId) };
});
handle('site:ships', async () => {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    const r = await esi.get(`/characters/${c.id}/ship/`, c.id).catch(() => null);
    if (r && r.ship_type_id) out.push({ id: c.id, name: c.name, shipTypeId: r.ship_type_id, ship: (sde.ready() && sde.type(r.ship_type_id) || {}).name || String(r.ship_type_id), shipName: r.ship_name || '' });
  }
  return out;
});
handle('fitlib:add', (eft, o) => require('./fitlib').add(eft, o || {}));
handle('fitlib:importText', (text, folder) => require('./fitlib').importText(text, folder));
handle('fitlib:importGame', () => require('./fitlib').importGame());
handle('fitlib:importDoctrines', () => require('./fitlib').importDoctrines());
handle('fitlib:update', (id, p) => require('./fitlib').update(id, p));
handle('fitlib:remove', id => require('./fitlib').remove(id));
handle('fitlib:export', folder => require('./fitlib').exportAll(folder));
handle('doc:parseEft', text => doctrines.parseEft(text));
handle('fitcode:encode', (eft, pilot) => require('./fitcode').encode(String(eft || ''), String(pilot || '')));
handle('fitcode:check', (text, fits) => require('./fitcode').check(String(text || ''), Array.isArray(fits) ? fits : []));
handle('doc:evaluate', (doctrine, hub) => doctrines.evaluate(doctrine, store.get().characters.filter(c => !c.needsReauth).map(c => c.id), workspace.get().audits, hub));

// ================= Wormhole mapper =================

wormhole.setListener((kind, data) => {
  if (win && !win.isDestroyed()) win.webContents.send('wh:event', { kind, data });
  if (kind === 'jump' && data.mapped && !data.gate && Notification.isSupported() && store.get().settings.notifications && !(win && win.isFocused())) {
    notify('New connection mapped', `${data.charName}: ${data.fromName} → ${data.toName}`, 'wormhole', data.charName);
  }
});
handle('wh:maps', () => workspace.get().maps);
handle('wh:op', (mapId, o) => wormhole.op(mapId, o));
handle('wh:system', id => wormhole.systemInfo(id));
handle('wh:activity', async ids => {
  const a = await wormhole.activity();
  const out = {};
  for (const id of ids) out[id] = { kills: a.kills[id] || null, jumps: a.jumps[id] ?? null };
  return out;
});
handle('wh:routes', id => wormhole.hubRoutes(id));
handle('wh:export', async (mapId, target) => {
  const data = whshare.exportMap(mapId, app.getVersion());
  if (target === 'code') { const code = whshare.toCode(data); clipboard.writeText(code); return { copied: true, chars: code.length, systems: data.map.systems.length }; }
  const safe = data.map.name.replace(/[^\w\- ]+/g, '').trim() || 'wormhole-map';
  const r = await dialog.showSaveDialog(win, { title: 'Export wormhole map', defaultPath: path.join(app.getPath('documents'), `${safe}.evewh.json`), filters: [{ name: 'EVE Toolkit wormhole map', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 1));
  return { file: r.filePath, systems: data.map.systems.length };
});
handle('wh:import', async (source, opts) => {
  let text;
  if (source === 'file') {
    const r = await dialog.showOpenDialog(win, { title: 'Import wormhole map', properties: ['openFile'], filters: [{ name: 'EVE Toolkit wormhole map', extensions: ['json', 'txt'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    if (fs.statSync(r.filePaths[0]).size > 6 * 1024 * 1024) throw new Error('That file is too big to be a wormhole map.');
    text = fs.readFileSync(r.filePaths[0], 'utf8');
  } else if (source === 'clipboard') text = clipboard.readText();
  else text = String(source || '');
  let res;
  if (String(text || '').includes(whshare.PREFIX) || /"format"\s*:\s*"eve-toolkit-wormhole-map"/.test(text || '')) res = whshare.importMap(text, opts || {});
  else {
    // Pathfinder, Wanderer, Nexum or a plain list of systems
    const parsed = await whimport.build(whimport.parseForeign(text), { lookup: wormhole.systemByName, info: wormhole.systemInfo });
    if (!parsed.systems.length) throw new Error(parsed.unknown.length ? `Couldn't find these systems: ${parsed.unknown.slice(0, 6).join(', ')}` : 'No systems found to import.');
    res = whshare.importParsed(parsed, opts || {});
    res.foreign = parsed.source; res.unknown = parsed.unknown;
  }
  return { ...res, from: { name: res.from.name, exportedAt: res.from.exportedAt, app: res.from.app || res.foreign } };
});
handle('wh:roll', o => require('./whroll').plan(o));
handle('wh:rollPresets', () => require('./whroll').PRESETS);
handle('wh:track', (mapId, pilots) => wormhole.startTracking(mapId, pilots));
handle('wh:untrack', () => wormhole.stopTracking());
handle('wh:status', async () => {
  const st = wormhole.status();
  const ids = Object.values(st.ships).filter(Boolean);
  const names = ids.length ? await esi.resolveNames(ids) : {};
  return { ...st, shipNames: Object.fromEntries(Object.entries(st.ships).map(([c, t]) => [c, names[t] || null])) };
});

// ================= PI planner =================

handle('pi:types', async names => {
  const [ids, prices] = await Promise.all([esi.typeIdsByName(names), esi.marketPrices()]);
  const out = {};
  for (const n of names) out[n] = { id: ids[n], price: ids[n] ? (prices.get(ids[n]) || 0) : 0 };
  return out;
});
handle('pi:capacity', async () => {
  const out = [];
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    try {
      const s = await esi.get(`/characters/${c.id}/skills/`, c.id);
      const lv = id => ((s.skills.find(k => k.skill_id === id) || {}).active_skill_level) || 0;
      out.push({ id: c.id, name: c.name, maxPlanets: 1 + lv(2495), ccu: lv(2505), planetology: lv(2406), advPlanetology: lv(2403), remote: lv(13279) });
    } catch (e) { out.push({ id: c.id, name: c.name, error: e.message }); }
  }
  return out;
});
handle('pi:current', async () => {
  const out = { extracting: {}, producing: {}, colonies: 0, byPilot: [] };
  for (const c of store.get().characters.filter(x => !x.needsReauth)) {
    try {
      const r = await extra.planets(c.id);
      out.colonies += r.planets.length;
      out.byPilot.push({ id: c.id, name: c.name, colonies: r.planets.length, max: r.maxPlanets });
      for (const p of r.planets) {
        for (const e of p.extractors) if (e.product && !e.expired) out.extracting[e.product] = (out.extracting[e.product] || 0) + e.perHour;
        for (const f of p.factories) if (f.schematic && f.schematic !== 'Idle') out.producing[f.schematic] = (out.producing[f.schematic] || 0) + 1;
      }
    } catch { /* scope missing */ }
  }
  return out;
});
handle('pi:plans', () => store.get().piPlans || []);
handle('pi:savePlan', plan => {
  const d = store.get();
  d.piPlans = d.piPlans || [];
  if (!plan.id) plan.id = require('crypto').randomBytes(6).toString('hex');
  plan.savedAt = new Date().toISOString();
  const i = d.piPlans.findIndex(p => p.id === plan.id);
  if (i === -1) d.piPlans.push(plan); else d.piPlans[i] = plan;
  store.save();
  return d.piPlans;
});
handle('pi:deletePlan', id => { const d = store.get(); d.piPlans = (d.piPlans || []).filter(p => p.id !== id); store.save(); return d.piPlans; });

// Skills
handle('esi:skillInfo', async (charId, typeId) => {
  const info = await esi.skillInfo(typeId);
  const [names, skills] = await Promise.all([
    esi.resolveNames(info.requires.map(r => r.id), charId),
    esi.get(`/characters/${charId}/skills/`, charId).catch(() => ({ skills: [] }))
  ]);
  const lv = new Map(skills.skills.map(k => [k.skill_id, k.trained_skill_level]));
  const sp = new Map(skills.skills.map(k => [k.skill_id, k.skillpoints_in_skill]));
  return {
    ...info,
    trainedLevel: lv.get(typeId) || 0,
    spInSkill: sp.get(typeId) || 0,
    requires: info.requires.map(r => ({ ...r, name: names[r.id], trained: lv.get(r.id) || 0 }))
  };
});

// ================= Corp / alliance mode =================

const directors = () => store.get().characters.filter(c => !c.needsReauth && auth.CORP_SCOPES.some(s => (c.scopes || []).includes(s)));
/** Who a corp alert (structures, moon chunks) counts as: the director if their alerts are on, otherwise any pilot
 *  in the same corp with alerts on. When every pilot in that corp is set to No alerts, it stays in the inbox only. */
async function corpAlertPilot(dir) {
  if (!pilotalerts.quiet(dir.id)) return dir.id;
  const mine = await corp.corpOf(dir.id).catch(() => null);
  if (!mine) return dir.id;
  for (const c of store.get().characters.filter(x => x.id !== dir.id && !pilotalerts.quiet(x.id))) {
    const o = await corp.corpOf(c.id).catch(() => null);
    if (o && o.corporationId === mine.corporationId) return c.id;
  }
  return dir.id;
}

handle('corp:directors', async () => {
  const out = [];
  for (const d of directors()) {
    const info = await corp.corpOf(d.id).catch(() => null);
    out.push({ id: d.id, name: d.name, corporationId: info ? info.corporationId : null, allianceId: info ? info.allianceId : null });
  }
  return out;
});
handle('corp:overview', id => corp.overview(id));
handle('corp:members', id => corp.members(id));
handle('corp:structures', id => corp.structures(id));
handle('corp:fuel', id => require('./corpstats').fuel(id));
handle('corp:leaderboard', (id, o) => require('./corpstats').leaderboard(id, o || {}));
handle('corp:moons', id => corp.moons(id));
handle('corp:wallets', (id, div) => corp.wallets(id, div));
handle('corp:contracts', id => corp.contracts(id));
handle('corp:orders', id => corp.orders(id));
handle('corp:industry', id => corp.industry(id));
handle('corp:assets', id => corp.assets(id));
handle('corp:killmails', id => corp.killmails(id));
handle('corp:killmailByLink', (link, id) => corp.killmailByLink(link, id));
handle('corp:structureNotifications', id => corp.structureNotifications(id));
handle('corp:lookupCharacter', name => corp.lookupCharacter(name));

// Workspace
handle('ws:get', () => { const w = workspace.get(); return { ops: w.ops, timers: w.timers, fleets: w.fleets, srp: w.srp, hr: w.hr, doctrines: w.doctrines || [], invoices: w.invoices || [], alts: w.alts || {}, srpRules: w.srpRules, buybackRules: w.buybackRules, audits: w.audits, sync: w.sync, discord: workspace.discordPublic() }; });
handle('ws:upsert', async (collection, item, notify) => {
  const saved = workspace.upsert(collection, item);
  if (notify) await announce(collection, saved, notify).catch(e => { saved.__discordError = e.message; });
  return saved;
});
handle('ws:remove', (collection, id) => workspace.remove(collection, id));
handle('ws:setSrpRules', r => workspace.setSection('srpRules', r));
handle('ws:export', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Export corp workspace', defaultPath: `eve-toolkit-workspace-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'Workspace', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, JSON.stringify(workspace.exportData({ includeDiscord: true }), null, 2));
  return r.filePath;
});
handle('ws:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import corp workspace or audit files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'EVE Toolkit files', extensions: ['json'] }] });
  if (r.canceled) return null;
  const results = [];
  for (const f of r.filePaths) {
    try {
      const obj = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (obj.format === 'eve-companion-audit') results.push({ file: f, kind: 'audit', ...workspace.importAudit(obj) });
      else results.push({ file: f, kind: 'workspace', counts: workspace.importData(obj) });
    } catch (e) { results.push({ file: f, error: e.message }); }
  }
  return results;
});
handle('ws:removeAudit', id => workspace.removeAudit(id));

// Member side: export my audit for corp leadership
handle('audit:export', async charId => {
  const data = await audit.build(charId);
  const safeName = String(data.character.name || charId).replace(/[^\w -]/g, '');
  const r = await dialog.showSaveDialog(win, { title: 'Export audit for your corp', defaultPath: `${safeName} - audit ${data.exportedAt.slice(0, 10)}.json`, filters: [{ name: 'Audit', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
  return r.filePath;
});

// Fleet tracker
fleetTracker.setListener(snap => { if (win && !win.isDestroyed()) win.webContents.send('fleet:update', snap); });
handle('fleet:status', () => fleetTracker.snapshot());
handle('fleet:check', fcId => corp.currentFleet(fcId));
handle('fleet:start', async opts => {
  const fc = store.get().characters.find(c => c.id === opts.fcId);
  const snap = fleetTracker.start({ ...opts, fcName: fc ? fc.name : '' });
  if (opts.ping) await discord.postWebhook('ops', { title: `Fleet forming: ${opts.name}`, description: opts.ping === true ? '' : String(opts.ping), fields: [{ name: 'FC', value: fc ? fc.name : '' }, { name: 'Doctrine', value: opts.doctrine }] }).catch(() => {});
  return snap;
});
handle('fleet:stop', () => fleetTracker.stop());

// Discord
handle('discord:set', patch => workspace.setDiscord(patch));
handle('discord:test', kind => discord.testWebhook(kind));
handle('discord:guild', () => discord.guildInfo());
handle('discord:link', (charId, userId) => workspace.linkDiscord(charId, userId));
handle('discord:sync', () => runRoleSync());

async function announce(collection, item, kind) {
  const fmt = d => d ? `<t:${Math.floor(Date.parse(d) / 1000)}:F> (<t:${Math.floor(Date.parse(d) / 1000)}:R>)` : '';
  if (collection === 'ops') return discord.postWebhook('ops', { title: `${item.importance === 'high' ? '🚨 ' : ''}Op: ${item.title}`, description: item.description, fields: [
    { name: 'Form-up', value: fmt(item.start) , inline: false }, { name: 'FC', value: item.fc }, { name: 'Doctrine', value: item.doctrine }, { name: 'Location', value: item.location }, { name: 'Type', value: item.type }] });
  if (collection === 'timers') return discord.postWebhook('timers', { title: `Timer: ${item.structure || item.type}`, fields: [
    { name: 'Exits', value: fmt(item.time), inline: false }, { name: 'System', value: item.system }, { name: 'Timer', value: item.timerType }, { name: 'Owner', value: item.owner }, { name: 'Objective', value: item.objective }], description: item.notes });
  if (collection === 'srp') return discord.postWebhook('srp', { title: `SRP ${item.status}: ${item.pilot} – ${item.ship}`, url: item.killmailId ? `https://zkillboard.com/kill/${item.killmailId}/` : undefined, fields: [
    { name: 'Payout', value: item.payout ? Math.round(item.payout).toLocaleString('en-AU') + ' ISK' : '' }, { name: 'Loss value', value: item.lossValue ? Math.round(item.lossValue).toLocaleString('en-AU') + ' ISK' : '' }, { name: 'Fleet', value: item.fleet }, { name: 'Notes', value: item.decisionNote, inline: false }] });
  if (collection === 'hr') return discord.postWebhook('hr', { title: `Application ${item.status}: ${item.name}`, url: `https://zkillboard.com/character/${item.characterId}/`, fields: [
    { name: 'Recruiter', value: item.recruiter }, { name: 'Corp history', value: item.corpCount ? item.corpCount + ' corporations' : '' }, { name: 'Audit', value: item.auditAttached ? 'Attached' : 'Not supplied' }] });
}

async function runRoleSync() {
  const memberships = new Map();
  for (const d of directors()) {
    const info = await corp.corpOf(d.id);
    const m = await corp.members(d.id);
    for (const p of m.list) {
      const cur = memberships.get(p.id) || { inCorp: false, inAlliance: false, titles: [] };
      cur.inCorp = true; cur.inAlliance = !!info.allianceId; cur.titles = cur.titles.concat(p.titles);
      memberships.set(p.id, cur);
    }
  }
  if (!memberships.size) throw new Error('No director pilots could read a member list.');
  return discord.syncRoles(memberships);
}

// Background: structure alerts, low fuel, op reminders, role sync
const startedAt = Date.now();
async function corpBackground() {
  const w = workspace.get();
  const d = w.discord;
  const once = key => { if (w.alerted[key]) return false; w.alerted[key] = Date.now(); workspace.save(); return true; };
  // prune old alert keys
  for (const [k, t] of Object.entries(w.alerted)) if (Date.now() - t > 30 * 86400000) delete w.alerted[k];
  for (const dir of directors()) {
    if (d.alertStructures) {
      try {
        const notes = await corp.structureNotifications(dir.id);
        for (const n of notes.filter(x => x.alert && Date.parse(x.timestamp) > startedAt - 3600000)) {
          if (!once('note:' + n.id)) continue;
          await discord.postWebhook('structures', { title: `⚠ ${n.typeLabel}`, fields: [{ name: 'System', value: n.system }, { name: 'Structure', value: n.structureType }, { name: 'Timer ends', value: n.timerEnd ? `<t:${Math.floor(Date.parse(n.timerEnd) / 1000)}:F>` : '' }], footer: `Seen by ${dir.name}` }).catch(() => {});
          if (Notification.isSupported() && store.get().settings.notifications) notify(dir.name, `${n.typeLabel}${n.system ? ' in ' + n.system : ''}`, 'structures', await corpAlertPilot(dir));
        }
      } catch { /* missing scope or role */ }
      try {
        const st = await corp.structures(dir.id);
        for (const s of st.structures) {
          if (s.fuelDays !== null && s.fuelDays < d.fuelWarnDays && once(`fuel:${s.id}:${new Date().toISOString().slice(0, 10)}`)) {
            await discord.postWebhook('structures', { title: `⛽ Low fuel: ${s.name}`, color: 0xe8b64c, fields: [{ name: 'Remaining', value: `${s.fuelDays.toFixed(1)} days` }, { name: 'System', value: s.system }, { name: 'Runs out', value: `<t:${Math.floor(Date.parse(s.fuelExpires) / 1000)}:F>` }] }).catch(() => {});
          }
        }
      } catch { /* ignore */ }
    }
  }
  // Moon chunks: an hour before arrival, and when ready
  if (d.alertMoons !== false) {
    for (const dir of directors()) {
      try {
        for (const e of await corp.extractions(dir.id)) {
          const t = Date.parse(e.arrival) - Date.now();
          const where = e.moon || e.structure || 'a moon';
          if (t > 0 && t < 60 * 60000 && once(`chunk-soon:${e.structureId}:${e.arrival}`)) {
            notify('Moon chunk in ' + Math.round(t / 60000) + ' min', where, 'structures', await corpAlertPilot(dir));
            await discord.postWebhook('structures', { title: `🌑 Moon chunk arrives in ${Math.round(t / 60000)} min`, color: 0x4fd1c5, fields: [{ name: 'Moon', value: where }, { name: 'Refinery', value: e.structure || '' }, { name: 'Arrives', value: `<t:${Math.floor(Date.parse(e.arrival) / 1000)}:F>` }] }).catch(() => {});
          } else if (t <= 0 && t > -6 * 3600000 && once(`chunk-ready:${e.structureId}:${e.arrival}`)) {
            notify('Moon chunk ready', `${where}: fire the laser before ${new Date(e.decay).toISOString().slice(11, 16)} EVE or it breaks by itself`, 'structures', await corpAlertPilot(dir));
          }
        }
      } catch { /* missing role or scope */ }
    }
  }
  if (d.remindOps) {
    for (const op of w.ops) {
      const t = Date.parse(op.start) - Date.now();
      if (t > 0 && t < 30 * 60000 && once('opremind:' + op.id)) {
        await discord.postWebhook('ops', { title: `⏰ Forming in ${Math.round(t / 60000)} min: ${op.title}`, fields: [{ name: 'FC', value: op.fc }, { name: 'Doctrine', value: op.doctrine }, { name: 'Location', value: op.location }] }).catch(() => {});
        notify('Op starting soon', `${op.title} forms in ${Math.round(t / 60000)} minutes`, 'ops');
      }
    }
    for (const tm of w.timers) {
      const t = Date.parse(tm.time) - Date.now();
      if (t > 0 && t < 60 * 60000 && once('timerremind:' + tm.id)) {
        await discord.postWebhook('timers', { title: `⏰ Timer in ${Math.round(t / 60000)} min: ${tm.structure || tm.type}`, fields: [{ name: 'System', value: tm.system }, { name: 'Objective', value: tm.objective }] }).catch(() => {});
        notify('Timer soon', `${tm.structure || tm.type} in ${tm.system} exits in ${Math.round(t / 60000)} minutes`, 'ops');
      }
    }
  }
  if (d.syncEnabled && (!d.lastSync || Date.now() - Date.parse(d.lastSync) > 6 * 3600000)) {
    try { await runRoleSync(); } catch { /* shown in UI */ }
  }
}
setInterval(() => { if (app.isReady()) corpBackground().catch(() => {}); }, 5 * 60000);

// ---------- Lifecycle ----------

app.on('second-instance', (_e, _argv, _cwd, data) => {
  if (data && data.execPath && newerVersion(data.version, app.getVersion())) {
    // Hand over to the newer build
    quitting = true;
    try { store.saveNow(); workspace.saveNow(); } catch {}
    app.relaunch({ execPath: data.execPath, args: [] });
    app.exit(0);
    return;
  }
  showWindow();
});

app.whenReady().then(() => {
  setTimeout(() => updater.cleanup(), 8000);
  diag.info('app', `start ${app.getVersion()} on ${process.platform} ${require('os').release()}`);
  store.load();
  workspace.load();
  sde.load();
  setTimeout(() => { intel.restartIfEnabled(); syncClipwatch(); }, 3000);
  overlay.registerShortcuts();
  setTimeout(() => overlay.restore(), 1500);
  pve.start((ch, run) => {
    sendWin(ch, run); overlay.send(ch, run);
    if (ch === 'abyss:end') notify(run.died ? 'Abyss run: ship lost' : `Abyss run finished: ${run.minutes} min`, run.died ? `${run.charName} came back in a capsule.` : `${run.charName}: paste your loot in EVE Toolkit (Finance → Ratting & Abyss) to value the run.`, 'general', run.charName);
  });
  createWindow();
  createTray();
  schedulePolling();
  setTimeout(() => checkQueues(false), 15_000);
});

app.on('will-quit', () => overlay.unregister());
let quietInstall = false;
app.on('before-quit', e => {
  // A quietly downloaded update installs as the app closes (without reopening it)
  if (!quietInstall && store.get().settings.autoUpdate && updater.isPrepared() && updater.status().phase === 'ready') {
    quietInstall = true; e.preventDefault();
    try { store.saveNow(); workspace.saveNow(); } catch {}
    try { updater.install(() => { quitting = true; app.quit(); }, { restart: false }); } catch (err) { diag.warn('update', err.message); app.quit(); }
  }
});
app.on('before-quit', () => { quitting = true; store.saveNow(); try { if (fleetTracker.snapshot()) fleetTracker.stop(); workspace.saveNow(); } catch {} });
app.on('window-all-closed', () => {
  if (!tray || !store.get().settings.minimizeToTray) app.quit();
});
