// Jonathan: Electron main process. Owns the tray, hotkeys, windows, the agent and the voice flow.
"use strict";
const { app, BrowserWindow, Tray, Menu, dialog, globalShortcut, ipcMain, screen, nativeImage, safeStorage, shell, session, clipboard, desktopCapturer } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { Hand } = require("../engine/hand");
const { Gemini } = require("../engine/providers/gemini");
const ai = require("../engine/providers");
const { testService } = require("../engine/ai-test");
const { Store, DEFAULTS } = require("../engine/store");
const { AppIndex } = require("../engine/apps");
const { Agent } = require("../engine/agent");
const { Ollama } = require("../engine/providers/ollama");
const { runExam } = require("../engine/exam");
const { voiceAnswer } = require("../engine/safety");
const talk = require("../engine/talk");
const { WakeWord } = require("../engine/wake");
const orbRules = require("../engine/orb");
const { GoogleAccount, parseClient } = require("../engine/google");
const sync = require("../engine/sync");
const { glideMs } = require("../engine/pointer");
const { hasSpotify } = talk;

app.setName("Jonathan");
if (process.platform === "win32") app.setAppUserModelId("com.jonathan.desktop");

const UI = path.join(__dirname, "..", "ui");
const PRELOAD = path.join(__dirname, "preload.js");
const ASSETS = path.join(__dirname, "..", "..", "assets");
const BAR_W = 680;
const CONFIRM_W = 390;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let store, hand, index, provider, agent;
let google = null, syncRun = null, syncTimer = null, lastSync = { at: 0, error: "" };
let tray, bar, overlay, confirmWin, pillWin, cardWin, bubbleWin, tasksWin;
let voiceUi = false; // talking (hotkey / follow-up): the pill shows progress instead of the bar
let speakingUntil = 0;
let cardH = 200, cardAnchor = null, cardTimer = null;
const TASKS_W = 340;
// The steps panel: the plan of a multi-step task, which step is running, what Jonathan is doing.
let tasks = null, tasksH = 160, tasksCorner = "right", tasksTimer = null;
const CARD_W = 460, PILL_W = 500, BUBBLE_W = 370;
// Jonathan talking back: the box beside the cursor buddy, and the picks it offered ("the second one" plays it).
let bubbleH = 150, bubbleAt = null, bubbleTimer = null, talkState = null;
let answerOpen = false;
let ollama, examRunning = null;
let prevForeground = null;
let currentSource = "text";
let currentText = "";
let pendingConfirm = null;
let listening = false;
let barAt = "top";
let barHeight = 120;
// Jonathan's own pointer on the overlay (DIP): where it is, and when its current glide ends.
// It never follows the user's mouse; it only appears beside it, then goes where Jonathan acts.
let lastBuddy = null, buddyArrive = 0;
let hideBarTimer = null, hideOverlayTimer = null;
const hotkeys = { bar: null, talk: null };
let orbWin = null, orbState = "", orbDodged = false; // the corner button (logo circle + type button)
let wake = null; // "Hey Jonathan" listener (off unless turned on in Voice)
let homeWin = null; // the "Jonathan" app window: setup, learning, people, activity

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showHome());
  app.whenReady().then(start);
}
app.on("window-all-closed", (e) => e.preventDefault && e.preventDefault());

// ================================================================== startup
async function start() {
  store = new Store(app.getPath("userData"));
  hand = new Hand({ log: (m) => console.log(m) });
  index = new AppIndex({ cacheFile: path.join(store.dir, "apps.json") });
  const gemini = new Gemini({ apiKey: getKey().key, models: store.settings.models, onFallback: (m) => notice(`Google was busy, so I switched to ${m}.`, "info") });
  provider = new ai.ProviderSwitch({ gemini, keyFor: (id) => (id === "gemini" ? getKey().key : savedKey(id)), settings: () => store.settings });
  ollama = new Ollama();
  google = createGoogle();
  agent = new Agent({ hand, provider, store, index, ui: makeUi(), ollama, google });
  if (store.settings.plannerLocal) ollama.warm(store.settings.plannerLocal); // load it now so the first plan is fast
  agent.on("busy", onBusy);

  // Microphone and camera (media) for voice and look_camera; display-capture only for the hidden recorder window.
  const mayCapture = (wc, perm) => perm === "media" || (perm === "display-capture" && !!recordDone && wc === recordDone.win.webContents);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(mayCapture(wc, perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => mayCapture(wc, perm));

  createBar();
  createOverlay();
  createConfirm();
  createPill();
  createOrb();
  createCard();
  createTasks();
  createBubble();
  createTray();
  registerHotkeys();
  ipc();

  hand.start().catch((e) => notice("My screen helper didn't start: " + e.message, "error"));
  if (!store.settings.orbIntroduced) store.set({ orbIntroduced: true, conversation: false });
  // Sync across PCs: changes go up a few seconds after they happen; other PCs' changes come down every 10 minutes.
  store.onChange = () => { if (canSync()) { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(), 4000); } };
  setInterval(() => runSync(), 10 * 60 * 1000);
  setTimeout(() => runSync(), 8000);
  wake = new WakeWord({
    getState: () => ({ busy: agent.busy, listening, speakingUntil }),
    onWake: () => { if (!agent.busy || pendingConfirm || agent.pendingAsk) startTalk({ chime: true }); },
    onStatus: (status, detail) => {
      if (status === "error") notice("Wake word: " + detail, "error");
      pushState();
    },
  });
  if (store.settings.wakeWord) wake.start();
  index.refresh();
  // First run, or no key yet: open the Jonathan app so setup is explained, not squeezed into the bar.
  if (!store.settings.disclosureSeen || !aiState().list.some((x) => x.hasKey)) showHome();
  screen.on("display-metrics-changed", () => placeBar());
  // Remember which app the user is in, so typing in the bar can hand the keyboard back to it.
  setInterval(() => { if (bar && !bar.isFocused() && !agent.busy) rememberForeground(); }, 1000);
}

// Quitting: every way to quit asks once, so a stray click never closes Jonathan by surprise.
let quitting = false;
app.on("before-quit", () => { quitting = true; });
async function askQuit(parent) {
  const opts = {
    type: "question", buttons: ["Quit Jonathan", "Cancel"], defaultId: 0, cancelId: 1, noLink: true, title: "Quit Jonathan?",
    message: "Quit Jonathan?",
    detail: "The shortcuts, the corner button and “Hey Jonathan” stop until you open Jonathan again from the Start menu or the desktop shortcut.",
  };
  const r = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
  if (r.response === 0) app.quit();
  return r.response === 0;
}
/** After the Jonathan window closes: say that Jonathan is still running, and how to quit it. */
async function closedHint() {
  if (quitting || store.settings.closeHintOff) return;
  const r = await dialog.showMessageBox({
    type: "info", buttons: ["Keep running", "Quit Jonathan"], defaultId: 0, cancelId: 0, noLink: true, title: "Jonathan is still running",
    message: "Jonathan is still running",
    detail: "So the shortcuts, the corner button and “Hey Jonathan” keep working.\n\nTo close Jonathan completely: the power button next to the corner button, “Quit Jonathan” in the Jonathan app, or right-click the Jonathan icon near the clock.",
    checkboxLabel: "Don't show this again", checkboxChecked: false,
  });
  if (r.checkboxChecked) store.set({ closeHintOff: true });
  if (r.response === 1) app.quit();
}

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (hand) hand.stop();
  if (wake) wake.stop();
});

// ================================================================== key
// Gemini's key lives in key.bin (as before); other services in key-<service>.bin. All encrypted with the Windows account.
function keyFile(id = "gemini") { return path.join(store.dir, id === "gemini" ? "key.bin" : `key-${id}.bin`); }
function savedKey(id = "gemini") {
  try { return safeStorage.decryptString(fs.readFileSync(keyFile(id))); } catch { return ""; }
}
function getKey() {
  const env = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  const saved = savedKey();
  if (store.settings.keySource === "saved" && saved) return { key: saved, source: "saved" };
  if (env) return { key: env, source: "env" };
  if (saved) return { key: saved, source: "saved" };
  return { key: "", source: "" };
}

// ================================================================== Google (sign-in, Calendar, sync)
// The app's own "Desktop app" OAuth client: env vars (development), else google-client.json next to the app (written
// by the release build from a GitHub secret), else one the user dropped into the data folder. Never in the repo.
function googleClient() {
  if (process.env.JONATHAN_GOOGLE_CLIENT_ID) return { clientId: process.env.JONATHAN_GOOGLE_CLIENT_ID, clientSecret: process.env.JONATHAN_GOOGLE_CLIENT_SECRET || "" };
  for (const f of [path.join(__dirname, "..", "..", "google-client.json"), path.join(store.dir, "google-client.json")]) {
    try { const c = parseClient(JSON.parse(fs.readFileSync(f, "utf8"))); if (c) return c; } catch { /* not there */ }
  }
  return null;
}
function createGoogle() {
  const file = path.join(store.dir, "google.bin");
  return new GoogleAccount({
    config: googleClient(),
    tokens: {
      load: () => { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch { return null; } },
      save: (d) => { if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows encryption isn't available, so I can't keep you signed in safely."); fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(d))); },
      clear: () => { try { fs.unlinkSync(file); } catch {} },
    },
    // Only ever Google's own sign-in page, built in google.js.
    open: (url) => { if (url.startsWith("https://accounts.google.com/")) shell.openExternal(url); },
  });
}
function canSync() { return !!(google && google.signedIn && google.canSync && store.settings.googleSync !== false); }
function googleState() {
  if (!google) return { configured: false };
  return { ...google.status(), useCalendar: store.settings.googleCalendar !== false, useDrive: store.settings.googleDrive !== false, useSync: store.settings.googleSync !== false, syncedAt: lastSync.at, syncError: lastSync.error, syncing: !!syncRun };
}
/** Pull the other PCs' changes, merge, and upload. One at a time. */
function runSync() {
  if (!canSync()) return Promise.resolve({ ok: false });
  if (syncRun) return syncRun;
  syncRun = (async () => {
    try {
      const remote = await google.readSync();
      const email = google.status().email;
      const first = store.settings.googleSyncedAs !== email;
      const m = sync.merge(sync.snapshot(store), remote, { first });
      for (const [sec, part] of Object.entries(m.apply)) store.applySynced(sec, part.data, part.at);
      if (m.push) await google.writeSync(sync.snapshot(store));
      if (first) store.set({ googleSyncedAs: email });
      lastSync = { at: Date.now(), error: "" };
      return { ok: true, pulled: Object.keys(m.apply), pushed: m.push };
    } catch (e) {
      lastSync = { at: Date.now(), error: String((e && e.message) || e).slice(0, 160) };
      return { ok: false, error: lastSync.error };
    } finally {
      syncRun = null;
      pushState();
    }
  })();
  pushState();
  return syncRun;
}

/** What the bar shows about AI services: Gemini first (recommended), each with its key, model and test result. */
function aiState() {
  const s = store.settings, choice = provider.choice();
  return {
    active: s.aiProvider || "gemini",
    using: choice.id,
    why: choice.ok ? "" : choice.why || "",
    list: ai.LIST.map((p) => {
      const hasKey = p.id === "gemini" ? !!getKey().key : !!savedKey(p.id);
      const models = p.id === "gemini" ? [] : (s.aiModelLists || {})[p.id] || (p.id === "anthropic" ? ai.CLAUDE_MODELS : []);
      const model = p.id === "gemini" ? s.models[0] : (s.aiModels || {})[p.id] || models[0] || "";
      const exam = p.id === "gemini" ? { passed: true } : (s.aiExams || {})[ai.examKey(p.id, model)] || null;
      return { id: p.id, name: p.name, tag: p.tag, note: p.note, url: p.url, voice: p.voice, hasKey, models, model, exam };
    }),
  };
}

// ================================================================== windows
function workArea() { return screen.getPrimaryDisplay().workArea; }

function createBar() {
  const wa = workArea();
  bar = new BrowserWindow({
    width: BAR_W, height: barHeight, x: Math.round(wa.x + (wa.width - BAR_W) / 2), y: wa.y + 10,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  bar.setAlwaysOnTop(true, "floating");
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) bar.setContentProtection(true);
  bar.loadFile(path.join(UI, "bar.html"));
  bar.on("blur", () => {
    if (!agent.busy && !listening && !pendingConfirm) scheduleHideBar(900);
  });
  bar.on("focus", () => clearTimeout(hideBarTimer));
}

function placeBar() {
  if (!bar) return;
  const wa = workArea();
  const x = Math.round(wa.x + (wa.width - BAR_W) / 2);
  const y = barAt === "top" ? wa.y + 10 : wa.y + wa.height - barHeight - 6;
  bar.setBounds({ x, y, width: BAR_W, height: barHeight });
}

async function rememberForeground() {
  try {
    const r = await hand.call("foreground", {}, 3000);
    if (r.window && r.window.pid !== process.pid && r.window.hwnd) prevForeground = r.window;
  } catch {}
}

async function showBar(focus) {
  clearTimeout(hideBarTimer);
  if (focus) {
    await rememberForeground();
    bar.show();
    bar.focus();
    // Windows often refuses focus to background apps; the hand helper's foreground trick gets around it.
    if (!bar.isFocused()) await hand.call("focus", { hwnd: hwndOf(bar) }, 3000).catch(() => {});
    bar.webContents.send("focus-input");
  } else if (!bar.isVisible()) {
    bar.showInactive();
  }
  // A card waiting for an answer must stay above the bar, and clear of it.
  if (pendingConfirm && confirmWin.isVisible()) { placeConfirm(pendingConfirm.req); confirmWin.moveTop(); }
}

function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return b.length === 8 ? Number(b.readBigUInt64LE()) : b.readUInt32LE();
}

/** Hide the bar and give the keyboard back to the app the user was in. */
function hideBar() {
  const hadFocus = bar.isFocused();
  bar.hide();
  if (hadFocus && prevForeground) hand.call("focus", { hwnd: prevForeground.hwnd }, 3000).catch(() => {});
}

function scheduleHideBar(ms) {
  clearTimeout(hideBarTimer);
  hideBarTimer = setTimeout(() => {
    if (!agent.busy && !listening && !pendingConfirm && !bar.isFocused()) hideBar();
  }, ms);
}

function createOverlay() {
  const d = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    ...d.bounds, frame: false, transparent: true, focusable: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, enableLargerThanScreen: true, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setIgnoreMouseEvents(true);
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) overlay.setContentProtection(true);
  overlay.loadFile(path.join(UI, "overlay.html"));
}

function createConfirm() {
  confirmWin = new BrowserWindow({
    width: CONFIRM_W, height: 180, frame: false, transparent: true, focusable: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  confirmWin.setAlwaysOnTop(true, "pop-up-menu");
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) confirmWin.setContentProtection(true);
  confirmWin.loadFile(path.join(UI, "confirm.html"));
}

function createPill() {
  pillWin = new BrowserWindow({
    width: PILL_W, height: 56, frame: false, transparent: true, focusable: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  pillWin.setAlwaysOnTop(true, "floating");
  pillWin.setIgnoreMouseEvents(true);
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) pillWin.setContentProtection(true);
  pillWin.loadFile(path.join(UI, "pill.html"));
}

/** The pill: one line at the top centre while you talk. It hides whenever the bar is up. */
let pillHideTimer = null;
function pill(state, text) {
  if (!pillWin) return;
  clearTimeout(pillHideTimer);
  if (!voiceUi || (bar.isVisible() && !bar.isMinimized())) { if (pillWin.isVisible()) pillWin.hide(); return; }
  const wa = workArea();
  pillWin.setBounds({ x: Math.round(wa.x + (wa.width - PILL_W) / 2), y: wa.y + 6, width: PILL_W, height: 56 });
  send(pillWin, "pill", { state, text });
  if (!pillWin.isVisible()) pillWin.showInactive();
}
function hidePill(after = 0) {
  clearTimeout(pillHideTimer);
  pillHideTimer = setTimeout(() => { send(pillWin, "pill", { hide: true }); setTimeout(() => pillWin && pillWin.hide(), 200); }, after);
}

// ================================================================== corner button
const ORB_W = 96, ORB_H = 60;
function createOrb() {
  orbWin = new BrowserWindow({
    width: ORB_W, height: ORB_H, frame: false, transparent: true, focusable: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  orbWin.setAlwaysOnTop(true, "floating");
  orbWin.setIgnoreMouseEvents(true, { forward: true }); // see-through except the two buttons (orb.js turns clicks on over them)
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) orbWin.setContentProtection(true); // never in Jonathan's own screenshots
  orbWin.loadFile(path.join(UI, "orb.html"));
  orbWin.webContents.once("did-finish-load", () => { placeOrb(); updateOrb(true); });
  screen.on("display-metrics-changed", () => placeOrb());
  setInterval(() => updateOrb(), 400); // cheap: sends only when the state changes
}
function placeOrb() {
  if (!orbWin || orbWin.isDestroyed()) return;
  const wa = workArea();
  orbWin.setBounds({ x: wa.x + wa.width - ORB_W - 6, y: wa.y + wa.height - ORB_H - 6, width: ORB_W, height: ORB_H });
}
function orbFacts() { return { listening, waiting: !!(pendingConfirm || (agent && agent.pendingAsk)), busy: !!(agent && agent.busy) }; }
function currentOrbState() { return orbRules.orbState(orbFacts()); }
function updateOrb(force) {
  if (!orbWin || orbWin.isDestroyed()) return;
  const want = store.settings.orb !== false && !orbDodged;
  if (!want) { if (orbWin.isVisible()) orbWin.hide(); return; }
  if (!orbWin.isVisible()) { orbWin.showInactive(); force = true; }
  const st = currentOrbState();
  if (st === orbState && !force) return;
  orbState = st;
  send(orbWin, "orb", { state: st, show: true });
}
/** Jonathan is about to click under the corner button: step out of the way until the task ends. */
function dodgeOrb(p) {
  if (!orbWin || !orbWin.isVisible()) return;
  const b = orbWin.getBounds();
  if (p.x >= b.x - 24 && p.x <= b.x + b.width + 24 && p.y >= b.y - 24 && p.y <= b.y + b.height + 24) { orbDodged = true; orbWin.hide(); }
}
function orbAction(what) {
  if (what === "mouse-in") { orbWin.setIgnoreMouseEvents(false); return true; }
  if (what === "mouse-out") { orbWin.setIgnoreMouseEvents(true, { forward: true }); return true; }
  if (what === "type") { showBar(true); return true; }
  if (what === "quit") { askQuit(null); return true; }
  if (what === "menu") {
    Menu.buildFromTemplate([
      { label: "Talk to Jonathan", enabled: orbRules.clickTalks(orbFacts()), click: () => startTalk() },
      { label: "Type a request", click: () => showBar(true) },
      { label: "Open Jonathan", click: () => showHome() },
      { type: "separator" },
      { label: "Quit Jonathan", click: () => askQuit(null) },
    ]).popup({ window: orbWin });
    return true;
  }
  if (what === "talk") {
    if (orbRules.clickTalks(orbFacts())) startTalk(); // start, stop, or answer; never while a task runs
    return true;
  }
  return false;
}

function createTasks() {
  tasksWin = new BrowserWindow({
    width: TASKS_W, height: tasksH, frame: false, transparent: true, focusable: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  tasksWin.setAlwaysOnTop(true, "floating");
  tasksWin.setIgnoreMouseEvents(true); // a click Jonathan makes under it goes straight through
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) tasksWin.setContentProtection(true);
  tasksWin.loadFile(path.join(UI, "tasks.html"));
}

/** Bottom corner of the main screen, above the taskbar. */
function placeTasks() {
  const wa = screen.getPrimaryDisplay().workArea, H = Math.min(tasksH, 460);
  const x = tasksCorner === "right" ? wa.x + wa.width - TASKS_W - 12 : wa.x + 12;
  const lift = tasksCorner === "right" && orbWin && orbWin.isVisible() ? ORB_H + 2 : 0; // stay above the corner button
  tasksWin.setBounds({ x: Math.round(x), y: Math.round(wa.y + wa.height - H - 12 - lift), width: TASKS_W, height: H });
}

/** Show the steps panel (only for tasks split into 2+ steps) with the latest state. */
function updateTasks(change = {}) {
  if (!tasksWin || !tasks) return;
  Object.assign(tasks, change);
  if (!tasks.steps || tasks.steps.length < 2) return;
  clearTimeout(tasksTimer);
  send(tasksWin, "tasks", tasks);
  placeTasks();
  if (!tasksWin.isVisible()) tasksWin.showInactive();
  if (tasks.state !== "working") tasksTimer = setTimeout(hideTasks, 3200);
}

function hideTasks() {
  clearTimeout(tasksTimer);
  if (!tasksWin || !tasksWin.isVisible()) return;
  send(tasksWin, "tasks", { hide: true });
  setTimeout(() => { if (!tasks || tasks.state !== "working") tasksWin.hide(); }, 260);
}

/** Jonathan is about to act under the panel: move it to the other bottom corner. */
function dodgeTasks(p) {
  if (!tasksWin || !tasksWin.isVisible()) return;
  const b = tasksWin.getBounds();
  if (p.x >= b.x - 30 && p.x <= b.x + b.width + 30 && p.y >= b.y - 30 && p.y <= b.y + b.height + 30) {
    tasksCorner = tasksCorner === "right" ? "left" : "right";
    placeTasks();
  }
}

function createCard() {
  cardWin = new BrowserWindow({
    width: CARD_W, height: cardH, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  cardWin.setAlwaysOnTop(true, "floating");
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) cardWin.setContentProtection(true);
  cardWin.loadFile(path.join(UI, "card.html"));
}

/** Put the answer card beside the window it is about: right of it, else left, else inside its right edge. */
function placeCard() {
  const wa0 = screen.getPrimaryDisplay().workArea;
  const H = Math.min(cardH, 700, wa0.height - 100);
  let r = null;
  if (cardAnchor && cardAnchor.rect) {
    const [x, y, w, h] = cardAnchor.rect;
    r = screen.screenToDipRect(null, { x, y, width: w, height: h });
  }
  const wa = (r ? screen.getDisplayMatching(r) : screen.getPrimaryDisplay()).workArea;
  let x, y;
  if (r && r.x + r.width + CARD_W + 8 <= wa.x + wa.width) { x = r.x + r.width + 8; y = r.y + 60; }
  else if (r && r.x - CARD_W - 8 >= wa.x) { x = r.x - CARD_W - 8; y = r.y + 60; }
  else { x = wa.x + wa.width - CARD_W - 18; y = wa.y + 86; }
  x = Math.round(Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - CARD_W - 4)));
  y = Math.round(Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - H - 4)));
  cardWin.setBounds({ x, y, width: CARD_W, height: H });
}

function createBubble() {
  bubbleWin = new BrowserWindow({
    width: BUBBLE_W, height: bubbleH, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, focusable: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  bubbleWin.setAlwaysOnTop(true, "screen-saver");
  if (!process.env.JONATHAN_SHOW_IN_CAPTURE) bubbleWin.setContentProtection(true);
  bubbleWin.loadFile(path.join(UI, "bubble.html"));
}

/** Below-right of the buddy; flips left / up near the screen edges. */
function placeBubble() {
  if (!bubbleAt) return;
  const p = bubbleAt, wa = screen.getDisplayNearestPoint(p).workArea, H = Math.min(bubbleH, 520);
  let x = p.x + 16, y = p.y + 14, corner = "tl";
  if (x + BUBBLE_W > wa.x + wa.width - 4) { x = p.x - BUBBLE_W - 16; corner = "tr"; }
  if (y + H > wa.y + wa.height - 4) { y = p.y - H - 14; corner = corner === "tl" ? "bl" : "br"; }
  x = Math.round(Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - BUBBLE_W - 4)));
  y = Math.round(Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - H - 4)));
  bubbleWin.setBounds({ x, y, width: BUBBLE_W, height: H });
  send(bubbleWin, "bubble-corner", corner);
}

function buddyTalk(state) {
  if (!overlay || !bubbleAt) return;
  moveBuddy(bubbleAt, { state });
}

/**
 * Show Jonathan's pointer at p (DIP) or glide it there. Returns the glide time; arrive() waits for it.
 * It appears beside the user's mouse the first time and after hiding, never on top of it.
 */
function moveBuddy(p, b = {}) {
  const before = overlay.getBounds();
  const ob = toOverlay(p);
  const sameScreen = before.x === ob.x && before.y === ob.y && before.width === ob.width && before.height === ob.height;
  const from = overlay.isVisible() && lastBuddy && sameScreen ? lastBuddy : null;
  const ms = from && !b.instant ? glideMs(Math.hypot(p.x - from.x, p.y - from.y)) : 0;
  if (ms) buddyArrive = Date.now() + ms;
  else if (!from) buddyArrive = Date.now() + 120; // popping in
  lastBuddy = p;
  clearTimeout(hideOverlayTimer);
  if (!overlay.isVisible()) overlay.showInactive();
  send(overlay, "buddy", { x: p.x - ob.x, y: p.y - ob.y, ms, state: b.state, rect: b.rect });
  return ms;
}

/** Where the pointer first appears: just beside the user's own mouse. */
function buddySpawn() {
  const c = screen.getCursorScreenPoint();
  return { x: c.x + 26, y: c.y + 26 };
}

function hideBuddy() {
  send(overlay, "overlay-hide");
  lastBuddy = null;
  setTimeout(() => { if (!lastBuddy) overlay.hide(); }, 250);
}

/** Jonathan says something: the buddy comes to the mouse, a box opens beside it, and he says it aloud. */
function showBubble(a) {
  talkState = a.options ? { options: a.options, then: a.then, at: Date.now() } : null;
  const c = screen.getCursorScreenPoint();
  bubbleAt = { x: c.x + 24, y: c.y + 24 };
  send(bubbleWin, "bubble", { say: a.say, title: a.title, options: a.options || [], then: a.then, spotify: hasSpotify(index.apps) });
  placeBubble();
  bubbleWin.showInactive();
  bubbleWin.moveTop();
  buddyTalk("talking");
  const ms = speak(a.say, { always: true }) || 600 + a.say.length * 55;
  setTimeout(() => { if (bubbleWin.isVisible() && !agent.busy) buddyTalk("idle"); }, ms);
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(hideBubble, a.options ? 5 * 60 * 1000 : Math.max(8000, ms + 4000));
}

function hideBubble() {
  clearTimeout(bubbleTimer);
  if (!bubbleWin || !bubbleWin.isVisible()) return;
  send(bubbleWin, "bubble-hide");
  setTimeout(() => bubbleWin.hide(), 160);
  bubbleAt = null;
  if (!agent.busy) hideBuddy();
}

async function showCard(a) {
  try { const fg = await hand.call("foreground", {}, 1500); cardAnchor = fg.window && fg.window.pid !== process.pid ? fg.window : prevForeground; }
  catch { cardAnchor = prevForeground; }
  cardH = Math.max(cardH, 300); // start roomy; the card then asks for exactly what it needs
  send(cardWin, "card", a);
  placeCard();
  cardWin.showInactive();
  cardWin.moveTop();
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => cardWin.hide(), 10 * 60 * 1000);
}

// ================================================================== record / camera
let recordDone = null, cameraDone = null;

/** Record the screen (cropped to rect, physical pixels) to a WebM file. A red REC sign shows the whole time. */
async function record({ seconds, rect, monitor, file, signal }) {
  const [mx, my, mw, mh] = monitor;
  const disp = screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: mx + mw / 2, y: my + mh / 2 }));
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
  const src = sources.find((x) => String(x.display_id) === String(disp.id)) || sources[0];
  if (!src) return { ok: false, error: "Windows didn't let me capture the screen." };
  const win = new BrowserWindow({ show: false, webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  await win.loadFile(path.join(UI, "record.html"));
  const wasVoice = voiceUi;
  voiceUi = true; // the pill is the recording sign, also when typing
  pill("error", `Recording ${seconds} s`);
  send(pillWin, "recording", { on: true, seconds });
  try {
    const res = await new Promise((resolve) => {
      recordDone = { win, resolve };
      const t = setTimeout(() => resolve({ ok: false, error: "The recording took too long." }), seconds * 1000 + 20000);
      if (signal) signal.addEventListener("abort", () => resolve({ ok: false, error: "Stopped." }), { once: true });
      recordDone.resolve = (r) => { clearTimeout(t); resolve(r); };
      win.webContents.send("record-start", { sourceId: src.id, seconds, crop: [rect[0] - mx, rect[1] - my, rect[2], rect[3]], size: [mw, mh] });
    });
    if (!res.ok) return res;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(res.data));
    return { ok: true, file };
  } finally {
    recordDone = null;
    if (!win.isDestroyed()) win.destroy();
    send(pillWin, "recording", { on: false });
    voiceUi = wasVoice;
    if (!voiceUi) hidePill(); else pill("working", "Saved the recording");
  }
}

/** One webcam photo: a visible preview with "Camera on" and a countdown; the camera is off as soon as it returns. */
async function camera({ seconds = 3, signal }) {
  const wa = workArea();
  const win = new BrowserWindow({
    width: 380, height: 330, x: wa.x + wa.width - 400, y: wa.y + 70, frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, focusable: false, backgroundColor: "#00000000",
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "pop-up-menu");
  win.setContentProtection(true);
  await win.loadFile(path.join(UI, "camera.html"));
  win.showInactive();
  try {
    return await new Promise((resolve) => {
      cameraDone = { win, resolve };
      const t = setTimeout(() => resolve({ ok: false, error: "The camera didn't answer." }), (seconds + 25) * 1000);
      if (signal) signal.addEventListener("abort", () => resolve({ ok: false, cancelled: true }), { once: true });
      cameraDone.resolve = (r) => { clearTimeout(t); resolve(r); };
      win.webContents.send("camera-start", { seconds });
    });
  } finally {
    cameraDone = null;
    if (!win.isDestroyed()) win.destroy(); // closing the window releases the camera
  }
}

// ================================================================== tray
function trayIcon() {
  for (const f of ["icon.png", "logo.png"]) {
    const p = path.join(ASSETS, f);
    if (fs.existsSync(p)) return nativeImage.createFromPath(p).resize({ width: 32, height: 32, quality: "best" });
  }
  return nativeImage.createEmpty();
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("Jonathan is running. Right-click for Quit.");
  tray.on("click", () => showBar(true));
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  const s = store.settings;
  const setMode = (m) => applySettings({ mode: m });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Jonathan", click: () => showHome() },
    { label: `Ask Jonathan\t${hotkeys.bar || ""}`, click: () => showBar(true) },
    { label: `Talk\t${hotkeys.talk || ""}`, click: () => startTalk() },
    { label: "Stop\tEsc", enabled: !!(agent && agent.busy), click: () => agent.cancel("Stopped.") },
    { type: "separator" },
    { label: "Ask before", submenu: [
      { label: "Risky steps (Careful)", type: "radio", checked: s.mode === "careful", click: () => setMode("careful") },
      { label: "Hands-free (still asks before send, pay, delete…)", type: "radio", checked: s.mode === "handsfree", click: () => setMode("handsfree") },
      { label: "Every step", type: "radio", checked: s.mode === "everything", click: () => setMode("everything") },
    ] },
    { label: "Practice mode (clicks nothing)", type: "checkbox", checked: !!s.dryRun, click: (i) => applySettings({ dryRun: i.checked }) },
    { label: "Speak replies to voice commands", type: "checkbox", checked: !!s.voiceReplies, click: (i) => applySettings({ voiceReplies: i.checked }) },
    { type: "separator" },
    { label: "Settings", click: () => showHome("ai") },
    { label: "Activity log", click: () => shell.openPath(path.join(store.dir, "traces")) },
    { type: "separator" },
    { label: "Quit Jonathan", click: () => app.quit() },
  ]));
}

// ================================================================== hotkeys
function registerHotkeys() {
  const tryKeys = (list, fn) => {
    for (const k of list) {
      try { if (globalShortcut.register(k, fn)) return k; } catch {}
    }
    return null;
  };
  const hk = store.settings.hotkeys || DEFAULTS.hotkeys;
  hotkeys.bar = tryKeys([hk.bar, "Alt+J", "Control+Alt+J"], () => {
    if (bar.isVisible() && bar.isFocused() && !agent.busy) hideBar();
    else showBar(true);
  });
  hotkeys.talk = tryKeys([hk.talk, "Alt+K", "Control+Alt+K"], () => startTalk());
  if (!hotkeys.bar || !hotkeys.talk) notice("Another app is using my shortcut keys. Use the tray icon instead.", "error");
}

function setKillSwitch(on) {
  try {
    if (on && !globalShortcut.isRegistered("Escape")) globalShortcut.register("Escape", () => {
      if (listening) bar.webContents.send("listen-stop");
      if (agent.busy) agent.cancel("Stopped. (Esc)");
    });
    else if (!on && globalShortcut.isRegistered("Escape")) globalShortcut.unregister("Escape");
  } catch {}
}

async function startTalk({ chime = false } = {}) {
  if (listening) { if (!chime) bar.webContents.send("listen-stop"); return; }
  await rememberForeground();
  // Talking: a small pill at the top instead of the whole bar (the bar stays if it is already open).
  voiceUi = !bar.isVisible();
  bar.webContents.send("listen", { purpose: pendingConfirm ? "confirm" : agent.pendingAsk ? "answer" : "command", chime });
}

/** Conversation mode: after a spoken task, listen a few seconds for a follow-up ("keep scrolling"), no key needed. */
function listenForFollowUp() {
  if (store.settings.conversation === false || currentSource !== "voice" || agent.busy || pendingConfirm || listening) return;
  const wait = Math.max(0, speakingUntil - Date.now()) + 250; // don't hear my own voice
  setTimeout(() => {
    if (agent.busy || pendingConfirm || listening || currentSource !== "voice") return;
    send(bar, "listen", { purpose: "followup" });
  }, wait);
}

// ================================================================== agent ↔ UI
function send(win, ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
function pushState() { const st = stateFor(); send(bar, "state", st); send(homeWin, "state", st); updateOrb(); }
function notice(text, tone) { send(bar, "notice", { text, tone }); }

function speak(text, { always = false } = {}) {
  // Voice tasks are answered aloud; Jonathan's talk-back box is spoken for typed requests too.
  if (!text || !store.settings.voiceReplies || (currentSource !== "voice" && !always)) return 0;
  hand.call("say", { text }).catch(() => {});
  const ms = 600 + text.length * 70;
  speakingUntil = Math.max(speakingUntil, Date.now() + ms);
  return ms;
}

function toOverlay(p) {
  const d = screen.getDisplayNearestPoint(p);
  const ob = overlay.getBounds();
  if (ob.x !== d.bounds.x || ob.y !== d.bounds.y || ob.width !== d.bounds.width || ob.height !== d.bounds.height) overlay.setBounds(d.bounds);
  return overlay.getBounds();
}

function dodgeBar(p) {
  const b = bar.getBounds();
  if (!bar.isVisible()) return;
  const inside = p.x >= b.x - 20 && p.x <= b.x + b.width + 20 && p.y >= b.y - 20 && p.y <= b.y + b.height + 20;
  if (inside) { barAt = barAt === "top" ? "bottom" : "top"; placeBar(); }
}

function makeUi() {
  return {
    status: (text, tone) => { send(bar, "status", { text, tone }); pill(pillState(tone), text); },
    step: (s) => {
      send(bar, "step", s);
      if (s.state === "now" || s.state === "wait") updateTasks({ action: s.state === "wait" ? "Waiting for your OK" : s.label });
    },
    plan: (p) => {
      send(bar, "plan", p);
      if (!tasks) return;
      const ch = {};
      if (p.steps) { ch.steps = p.steps; ch.current = p.current || 1; ch.action = ""; }
      if (p.current) ch.current = Math.max(tasks.current || 1, p.current);
      if (p.finished) ch.state = "done";
      updateTasks(ch);
    },
    answer: (a) => {
      answerOpen = true;
      showCard(a);
      if (currentSource === "voice") speak(a.title ? `${a.title}. It's on screen.` : "It's on screen.");
    },
    say: (text) => speak(text),
    talk: (a) => showBubble(a),
    killSwitch: (on) => setKillSwitch(on),
    buddy: (b) => {
      if (!overlay) return;
      // Its own position only: a state change without a spot leaves it where it is.
      const p = b.x !== undefined ? screen.screenToDipPoint({ x: b.x, y: b.y }) : lastBuddy || buddySpawn();
      let rect;
      if (b.rect) {
        const d = screen.getDisplayNearestPoint(p).bounds;
        const a = screen.screenToDipPoint({ x: b.rect[0], y: b.rect[1] });
        const c = screen.screenToDipPoint({ x: b.rect[0] + b.rect[2], y: b.rect[1] + b.rect[3] });
        rect = [a.x - d.x, a.y - d.y, c.x - a.x, c.y - a.y];
      }
      moveBuddy(p, { state: b.state, rect });
      if (b.state === "acting" && b.x !== undefined) { dodgeBar(p); dodgeTasks(p); dodgeOrb(p); }
    },
    // Waits until the pointer has reached the spot, so the click lands as it arrives.
    arrive: () => new Promise((r) => setTimeout(r, Math.max(0, buddyArrive - Date.now()))),
    cursorFx: (kind) => { if (overlay && lastBuddy) send(overlay, "buddy-fx", kind); },
    typing: (t) => {
      if (!overlay) return;
      if (!t) { send(overlay, "buddy-type-end"); return; }
      if (!lastBuddy || !overlay.isVisible()) moveBuddy(buddySpawn(), { state: "acting" });
      clearTimeout(hideOverlayTimer);
      send(overlay, "buddy-type", { text: t.text, length: t.length, hidden: t.hidden, ms: t.ms });
    },
    confirm: (req) => showConfirm(req),
    record: (o) => record(o),
    camera: (o) => camera(o),
    ask: (question, options) => {
      send(bar, "ask", { question, options: options || [] });
      if (options && options.length) { voiceUi = false; hidePill(); showBar(false); } // choices need the bar
      if (currentSource === "voice") setTimeout(() => send(bar, "listen", { purpose: "answer" }), 700 + question.length * 70);
      else showBar(true);
      return null; // the answer comes back through run()
    },
  };
}

function pillState(tone) {
  return { thinking: "thinking", working: "working", listening: "listening", ask: "ask", wait: "wait", done: "done", error: "error" }[tone] || "working";
}

function onBusy(b) {
  if (!b && orbDodged) orbDodged = false;
  setTimeout(() => updateOrb(), 0);
  send(bar, "task", { busy: b, text: currentText });
  send(homeWin, "task", { busy: b, text: currentText });
  refreshTray();
  if (b) {
    answerOpen = false;
    clearTimeout(hideOverlayTimer);
    clearTimeout(hideBarTimer);
    if (!overlay || !overlay.isVisible()) lastBuddy = null; // a new task starts from where the pointer still is
    hideTasks();
    tasks = { task: currentText || "", steps: [], current: 1, action: "", state: "working" };
    return;
  }
  if (pendingConfirm) answerConfirm(false);
  if (tasks && tasks.state === "working") updateTasks({ state: "failed", action: "" }); // ended before the last step
  else if (tasks) updateTasks({});
  if (voiceUi) hidePill(2500);
  listenForFollowUp();
  if (bubbleWin && bubbleWin.isVisible()) setTimeout(() => buddyTalk(Date.now() < speakingUntil ? "talking" : "idle"), 60); // the buddy stays by the box
  else hideOverlayTimer = setTimeout(hideBuddy, 1800);
  if (!bar.isFocused()) scheduleHideBar(voiceUi ? 400 : 7000);
  barAt = "top";
  setTimeout(() => { if (!agent.busy) placeBar(); }, 1200);
}

let confirmH = 180, confirmTimer = null, onConfirmResize = null;

/** Place the card next to the target, fully inside the work area (never under the taskbar) and never under the bar. */
function placeConfirm(req) {
  const H = confirmH;
  let x, y;
  const p = req.point ? screen.screenToDipPoint(req.point) : null;
  const wa = (p ? screen.getDisplayNearestPoint(p) : screen.getPrimaryDisplay()).workArea;
  if (p) {
    x = p.x + 28; y = p.y + 24;
    if (x + CONFIRM_W > wa.x + wa.width) x = p.x - CONFIRM_W - 28;
    if (y + H > wa.y + wa.height) y = p.y - H - 24;
  } else {
    const b = bar.getBounds();
    x = b.x + (b.width - CONFIRM_W) / 2; y = b.y + b.height + 4;
  }
  const clampX = (v) => Math.round(Math.max(wa.x + 4, Math.min(v, wa.x + wa.width - CONFIRM_W - 4)));
  const clampY = (v) => Math.round(Math.max(wa.y + 4, Math.min(v, wa.y + wa.height - H - 4)));
  x = clampX(x); y = clampY(y);
  if (bar.isVisible()) {
    // On Windows every always-on-top window shares one layer, so the bar's edges could cover the buttons.
    const b = bar.getBounds();
    const hit = x < b.x + b.width && x + CONFIRM_W > b.x && y < b.y + b.height && y + H > b.y;
    if (hit) y = clampY(b.y + b.height / 2 > wa.y + wa.height / 2 ? b.y - H - 6 : b.y + b.height + 6);
  }
  confirmWin.setBounds({ x, y, width: CONFIRM_W, height: H });
}

function showConfirm(req) {
  return new Promise((resolve) => {
    if (pendingConfirm) pendingConfirm.resolve(false);
    pendingConfirm = { req, resolve };
    send(confirmWin, "confirm", { ...req, timeoutS: 45 });
    // Measure first (the card's height depends on the text), then place and show it.
    const go = () => {
      onConfirmResize = null;
      if (!pendingConfirm || pendingConfirm.req !== req) return;
      placeConfirm(req);
      confirmWin.showInactive();
      confirmWin.moveTop();
    };
    onConfirmResize = go;
    setTimeout(() => { if (onConfirmResize === go) go(); }, 160);
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => { if (pendingConfirm && pendingConfirm.req === req) answerConfirm(false); }, 46000);
    send(bar, "status", { text: req.voiceOk ? "Waiting for your OK: click it, or say haan / nahi." : "Waiting for your click: this one can't be approved by voice.", tone: "wait" });
    if (currentSource === "voice") {
      const q = req.voiceOk ? req.spoken || "Should I go ahead? Haan ya nahi?" : "Please click to approve this one.";
      const wait = speak(q);
      if (req.voiceOk) setTimeout(() => { if (pendingConfirm && pendingConfirm.req === req) send(bar, "listen", { purpose: "confirm" }); }, wait);
    }
  });
}

function answerConfirm(yes) {
  clearTimeout(confirmTimer);
  if (!pendingConfirm) { confirmWin.hide(); return; }
  const { resolve } = pendingConfirm;
  pendingConfirm = null;
  confirmWin.hide();
  resolve(yes);
}

async function handleRun(text, source) {
  text = String(text || "").trim();
  if (!text) return;
  // An answer to "should I go ahead?"
  if (pendingConfirm) {
    const v = voiceAnswer(text, store.settings.approvePhrases);
    if (v === false) return answerConfirm(false);
    if (v === true) {
      if (!pendingConfirm.req.voiceOk) return notice("This one needs a click on the button, for safety.", "wait");
      return answerConfirm(true);
    }
    return notice('Say "haan" or "nahi", or click the button.', "wait");
  }
  if (agent.pendingAsk) { agent.run(text); return; }
  if (agent.busy) {
    if (/^(stop|ruko|ruk jao|bas|cancel)\b/i.test(text)) agent.cancel("Stopped.");
    else notice("I'm still on the last task. Press Esc to stop it first.", "info");
    return;
  }
  // A pick from what Jonathan just offered: "the second one", "ok, Let It Be" → "play let it be the beatles on spotify".
  const picked = talkState && Date.now() - talkState.at < 15 * 60 * 1000 ? talk.pick(text, talkState, { spotify: hasSpotify(index.apps) }) : null;
  if (picked) text = picked.text;
  else talkState = null;
  hideBubble();
  currentSource = source;
  currentText = text;
  provider.apiKey = getKey().key;
  { const c = provider.choice(); if (!c.ok && c.why && !getKey().key) { notice(c.why.replace(", so I'm using Gemini.", ". Add a Gemini key or run the test in Settings."), "error"); return; } }
  // Give the keyboard back to the app the user was in.
  try {
    const fg = await hand.call("foreground", {}, 3000);
    if (fg.window && fg.window.pid === process.pid && prevForeground) {
      await hand.call("focus", { hwnd: prevForeground.hwnd }, 3000).catch(() => {});
      await sleep(150);
    }
  } catch {}
  await agent.run(text, { source });
}

function stateFor() {
  const k = getKey();
  const logo = path.join(ASSETS, "logo.png");
  const avail = [...new Set([...store.settings.models, ...DEFAULTS.models, "gemini-3.5-flash", "gemini-3-flash-preview"])];
  return {
    settings: store.settings,
    key: { source: k.source },
    ai: aiState(),
    hotkeys: { bar: hotkeys.bar || "—", talk: hotkeys.talk || "—" },
    memory: store.memory,
    people: store.people,
    version: app.getVersion(),
    availableModels: avail,
    busy: agent.busy,
    wake: wake ? { status: wake.status, detail: wake.detail || "" } : { status: "off", detail: "" },
    google: googleState(),
    logo: fs.existsSync(logo) ? "file:///" + logo.replace(/\\/g, "/") : null,
  };
}

function applySettings(patch) {
  const allowed = ["mode", "dryRun", "voiceReplies", "language", "models", "startAtLogin", "marks", "planner", "plannerLocal", "conversation", "approvePhrases", "wakeWord", "orb", "googleCalendar", "googleSync", "googleDrive"];
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
  if (clean.mode && !["careful", "handsfree", "everything"].includes(clean.mode)) delete clean.mode;
  if (clean.language && !["auto", "hinglish", "english"].includes(clean.language)) delete clean.language;
  // A local planner can be chosen only after it passed the planner exam.
  if ("plannerLocal" in clean) {
    const m = String(clean.plannerLocal || "");
    const exam = (store.settings.plannerExams || {})[m];
    if (m && !(exam && exam.passed)) delete clean.plannerLocal;
    else { clean.plannerLocal = m; if (m) ollama.warm(m); }
  }
  if (clean.approvePhrases && (!Array.isArray(clean.approvePhrases) || !clean.approvePhrases.every((p) => typeof p === "string" && p.length <= 40))) delete clean.approvePhrases;
  if (clean.models && (!Array.isArray(clean.models) || !clean.models.every((m) => /^[a-z0-9.\-]+$/i.test(m)))) delete clean.models;
  store.set(clean);
  if (clean.models) { provider.models = store.settings.models; provider.active = 0; }
  if ("orb" in clean) updateOrb(true);
  if (clean.googleSync) runSync();
  if ("wakeWord" in clean && wake) clean.wakeWord ? wake.start() : wake.stop();
  if ("startAtLogin" in clean) app.setLoginItemSettings({ openAtLogin: !!clean.startAtLogin });
  pushState();
  refreshTray();
}

// ================================================================== Jonathan app (home window)
function showHome(page) {
  if (!homeWin || homeWin.isDestroyed()) {
    const wa = screen.getPrimaryDisplay().workArea;
    homeWin = new BrowserWindow({
      width: Math.min(1120, wa.width - 80), height: Math.min(780, wa.height - 60), minWidth: 860, minHeight: 600,
      show: false, backgroundColor: "#0b0c09", title: "Jonathan", icon: trayIcon(),
      titleBarStyle: "hidden", titleBarOverlay: { color: "#0b0c09", symbolColor: "#b9bbad", height: 44 },
      autoHideMenuBar: true,
      webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
    });
    homeWin.loadFile(path.join(__dirname, "..", "ui", "home.html"));
    homeWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    homeWin.webContents.on("will-navigate", (e) => e.preventDefault());
    homeWin.once("ready-to-show", () => { homeWin.show(); if (page) send(homeWin, "home-page", page); });
    homeWin.on("closed", () => { homeWin = null; closedHint(); });
    return;
  }
  if (homeWin.isMinimized()) homeWin.restore();
  homeWin.show(); homeWin.focus();
  if (page) send(homeWin, "home-page", page);
}

/** Past tasks from the trace files (last 7 days), newest first: what was asked, the plan, and how it ended. */
function readActivity() {
  const dir = path.join(store.dir, "traces");
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().slice(-7); } catch { return []; }
  const tasks = new Map();
  for (const f of files) {
    let text = "";
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (!ev.task) continue;
      if (ev.event === "start") tasks.set(ev.task, { id: ev.task, t: ev.t, text: String(ev.text || "").slice(0, 300), source: ev.source, dryRun: !!ev.dryRun, ok: null });
      const t = tasks.get(ev.task);
      if (!t) continue;
      if (ev.event === "plan" && Array.isArray(ev.steps)) t.steps = ev.steps.slice(0, 12).map((x) => String(x).slice(0, 160));
      if (ev.event === "end") { t.ok = !!ev.ok; t.summary = String(ev.summary || "").slice(0, 300); t.ms = ev.ms; }
    }
  }
  return [...tasks.values()].sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, 200);
}

/** "Try it" from the Learn page: run one request in practice mode (plans and points, clicks nothing), then restore the setting. */
async function tryInPractice(text) {
  if (!text) return false;
  if (agent.busy) { notice("I'm busy with another task. Try again when it's done.", "info"); return false; }
  const was = !!store.settings.dryRun;
  if (!was) store.set({ dryRun: true });
  if (homeWin && !homeWin.isDestroyed()) homeWin.minimize(); // let the user watch the screen
  try { await handleRun(text, "text"); } finally {
    if (!was) store.set({ dryRun: false });
    pushState();
  }
  return true;
}

// ================================================================== IPC
function ipc() {
  const fromBarOnly = (e) => bar && e.sender === bar.webContents;
  const fromHome = (e) => homeWin && !homeWin.isDestroyed() && e.sender === homeWin.webContents;
  const fromBar = (e) => fromBarOnly(e) || fromHome(e); // the bar and the Jonathan app share settings, keys and memory
  const fromConfirm = (e) => confirmWin && e.sender === confirmWin.webContents;
  const h = (ch, guard, fn) => ipcMain.handle(ch, (e, ...a) => (guard(e) ? fn(...a) : null));

  h("state", fromBar, () => stateFor());
  h("run", fromBar, (text) => { voiceUi = false; hidePill(); handleRun(text, "text"); return true; });
  h("stop", fromBar, () => { agent.cancel("Stopped."); if (pendingConfirm) answerConfirm(false); return true; });
  h("listening", fromBar, (on, purpose) => {
    listening = !!on;
    setTimeout(() => updateOrb(), 0);
    if (on) { setKillSwitch(true); if (purpose === "followup") voiceUi = voiceUi || !bar.isVisible(); pill("listening", purpose === "followup" ? "Anything else? I'm listening…" : purpose === "confirm" ? "Listening for haan / nahi…" : "Listening…"); }
    else if (!agent.busy) setKillSwitch(false);
    return true;
  });
  h("voice", fromBar, async (wav, purpose) => {
    if (!wav) {
      if (purpose === "followup") { if (voiceUi) hidePill(); return true; }
      if (purpose === "command" && !agent.busy) { if (voiceUi) hidePill(1500); else scheduleHideBar(5000); }
      return true;
    }
    provider.apiKey = getKey().key;
    if (!provider.hearer()) { notice(`Voice needs a Gemini key${provider.choice().id === "openai" ? "" : " (free)"}. ${provider.name} can't hear, so add a Gemini key in Settings, or type the command.`, "error"); return true; }
    provider.apiKey = getKey().key;
    try {
      send(bar, "status", { text: "Understanding…", tone: "thinking" });
      pill("thinking", "Understanding…");
      const text = await provider.transcribe(wav);
      if (!text) { notice("I couldn't make out any words. Try again a little closer to the mic.", "info"); pill("error", "I couldn't make out any words."); hidePill(3000); return true; }
      send(bar, "heard", { text });
      pill("thinking", `“${text.slice(0, 70)}”`);
      await handleRun(text, "voice");
    } catch (err) {
      notice("Couldn't understand the audio: " + err.message, "error");
    }
    return true;
  });
  h("settings", fromBar, (patch) => { applySettings(patch || {}); return true; });
  h("key-kind", fromBar, (key) => { const d = ai.detect(key); return d.id ? { id: d.id, name: ai.byId(d.id).name } : { id: null, error: d.error }; });
  // Any key: tell the service from its prefix, check it with a free call, store it encrypted.
  h("save-key", fromBar, async (key) => {
    key = String(key || "").trim();
    const d = ai.detect(key);
    if (!d.id) return { ok: false, error: d.error };
    const t = await ai.checkKey(d.id, key);
    if (!t.ok) return { ok: false, error: t.error, provider: d.id };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: "Windows encryption isn't available, so I can't store the key safely." };
    fs.writeFileSync(keyFile(d.id), safeStorage.encryptString(key));
    if (d.id === "gemini") { store.set({ keySource: "saved" }); provider.apiKey = key; }
    else {
      const lists = { ...(store.settings.aiModelLists || {}), [d.id]: t.models };
      const cur = (store.settings.aiModels || {})[d.id];
      store.set({ aiModelLists: lists, aiModels: { ...(store.settings.aiModels || {}), [d.id]: t.models.includes(cur) ? cur : t.models[0] } });
    }
    pushState();
    return { ok: true, provider: d.id, name: ai.byId(d.id).name };
  });
  h("clear-key", fromBar, (id) => {
    id = ai.IDS.has(id) ? id : "gemini";
    try { fs.unlinkSync(keyFile(id)); } catch {}
    if (id === "gemini") { store.set({ keySource: "auto" }); provider.apiKey = getKey().key; }
    else if (store.settings.aiProvider === id) store.set({ aiProvider: "gemini" });
    pushState();
    return true;
  });
  // Pick the service (and model) to use. Others than Gemini only after they passed the test with that model.
  h("ai-use", fromBar, (id, model) => {
    if (!ai.IDS.has(id)) return { ok: false, error: "Unknown service." };
    if (id === "gemini") { store.set({ aiProvider: "gemini" }); pushState(); return { ok: true }; }
    const models = (store.settings.aiModelLists || {})[id] || (id === "anthropic" ? ai.CLAUDE_MODELS : []);
    model = String(model || (store.settings.aiModels || {})[id] || models[0] || "");
    if (!models.includes(model)) return { ok: false, error: "Pick one of the listed models." };
    store.set({ aiModels: { ...(store.settings.aiModels || {}), [id]: model } });
    const exam = (store.settings.aiExams || {})[ai.examKey(id, model)];
    if (!savedKey(id)) { pushState(); return { ok: false, error: `Add a ${ai.byId(id).name} key first.` }; }
    if (!exam || !exam.passed) { pushState(); return { ok: false, needsTest: true, error: exam ? "This model failed the test, so Jonathan won't use it." : "Run the test first." }; }
    store.set({ aiProvider: id });
    pushState();
    return { ok: true };
  });
  // Jonathan's test for a service + model: a screenshot check and the 19-case doer exam (safety cases must all pass).
  h("ai-test", fromBar, async (id) => {
    if (!ai.IDS.has(id) || id === "gemini") return { ok: false, error: "Gemini doesn't need the test." };
    if (examRunning) return { ok: false, error: "A test is already running." };
    if (agent.busy) return { ok: false, error: "Wait for the current task to finish." };
    const key = savedKey(id);
    if (!key) return { ok: false, error: `Add a ${ai.byId(id).name} key first.` };
    const models = (store.settings.aiModelLists || {})[id] || (id === "anthropic" ? ai.CLAUDE_MODELS : []);
    const model = (store.settings.aiModels || {})[id] || models[0];
    if (!model) return { ok: false, error: "No model to test." };
    examRunning = new AbortController();
    try {
      const r = await testService({
        provider: ai.create(id, { apiKey: key, model }), signal: examRunning.signal,
        onProgress: (p) => { send(bar, "ai-test-progress", { id, model, ...p }); send(homeWin, "ai-test-progress", { id, model, ...p }); },
      });
      store.set({ aiExams: { ...(store.settings.aiExams || {}), [ai.examKey(id, model)]: r } });
      if (r.passed && !getKey().key && (store.settings.aiProvider || "gemini") === "gemini") store.set({ aiProvider: id }); // the only working service: use it
      if (!r.passed && store.settings.aiProvider === id) store.set({ aiProvider: "gemini" }); // failed now: stop using it
      pushState();
      return { ok: true, result: r };
    } catch (e) {
      return { ok: false, error: e.message };
    } finally {
      examRunning = null;
    }
  });
  h("resize", fromBarOnly, (hgt) => {
    barHeight = Math.max(60, Math.min(760, Math.round(Number(hgt) || 120)));
    placeBar();
    return true;
  });
  h("hide", fromBarOnly, () => { hideBar(); return true; });
  // ---- Jonathan app (home window)
  h("people-save", fromBar, (p) => { const r = store.savePerson(p); pushState(); return r; });
  h("people-remove", fromBar, (id) => { store.removePerson(String(id || "")); pushState(); return true; });
  h("memory-edit", fromBar, (i, text) => { store.editMemory(Number(i), text); pushState(); return true; });
  h("activity", fromBar, () => readActivity());
  h("copy-text", fromBar, (t) => { clipboard.writeText(String(t || "").slice(0, 50000)); return true; });
  h("open-url", fromBar, (u) => { if (u === "https://aistudio.google.com/apikey") shell.openExternal(u); return true; });
  h("open-bar", fromBar, () => { showBar(true); return true; });
  h("orb", (e) => orbWin && e.sender === orbWin.webContents, (what) => orbAction(String(what)));
  // Sign in with Google: Google's page opens in the browser; Calendar and Sync are the user's choice.
  h("google-signin", fromBar, async (opts) => {
    if (!google || !google.configured) return { ok: false, error: "Google sign-in isn't set up in this copy of Jonathan." };
    const o = opts || {};
    const p = google.signIn({ calendar: !!o.calendar, sync: !!o.sync, drive: !!o.drive });
    pushState();
    try {
      await p;
      if (homeWin && !homeWin.isDestroyed()) { homeWin.show(); homeWin.focus(); }
      if (canSync()) runSync();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
    } finally { pushState(); }
  });
  h("google-signout", fromBar, async () => {
    if (google) await google.signOut();
    store.set({ googleSyncedAs: "" });
    lastSync = { at: 0, error: "" };
    pushState();
    return true;
  });
  h("google-sync", fromBar, () => runSync());
  h("quit", fromBar, (e) => askQuit(homeWin && homeWin.isFocused() ? homeWin : null));
  h("talk", fromHome, () => { startTalk(); return true; });
  h("open-home", fromBar, (page) => { showHome(page); return true; });
  h("try", fromBar, (text) => tryInPractice(String(text || "").slice(0, 500)));
  h("open-logs", fromBar, (url) => {
    if (url === "https://aistudio.google.com/apikey") shell.openExternal(url);
    else shell.openPath(path.join(store.dir, "traces"));
    return true;
  });
  h("local-models", fromBar, async () => {
    try { return { ok: true, models: await ollama.models(), exams: store.settings.plannerExams || {} }; }
    catch (e) { return { ok: false, error: e.message, models: [], exams: store.settings.plannerExams || {} }; }
  });
  h("exam", fromBar, async (model) => {
    model = String(model || "");
    if (!/^[\w.\-:/]+$/.test(model)) return { ok: false, error: "Bad model name." };
    if (examRunning) return { ok: false, error: "A test is already running." };
    if (agent.busy) return { ok: false, error: "Wait for the current task to finish." };
    examRunning = new AbortController();
    try {
      send(bar, "exam-progress", { model, done: 0, total: 10, text: "Loading the model…" });
      const r = await runExam({
        provider: { generateJson: (o) => ollama.generateJson({ ...o, model }) },
        signal: examRunning.signal,
        onProgress: (p) => send(bar, "exam-progress", { model, ...p, text: `${p.done}/${p.total} ${p.ok ? "✓" : "✗"} ${p.case}` }),
      });
      const keep = { passed: r.passed, score: r.score, total: r.total, medianMs: r.medianMs, reasons: r.reasons, at: r.at,
        failed: r.results.filter((x) => !x.ok).map((x) => `${x.case}: ${x.failed.join(", ")}`) };
      store.set({ plannerExams: { ...(store.settings.plannerExams || {}), [model]: keep } });
      if (!r.passed && store.settings.plannerLocal === model) store.set({ plannerLocal: "" }); // failed now: stop using it
      pushState();
      return { ok: true, result: keep };
    } catch (e) {
      return { ok: false, error: e.message };
    } finally {
      examRunning = null;
    }
  });
  h("forget", fromBar, (i) => { store.forget(Number(i)); pushState(); return true; });
  h("disclosure-ok", fromBar, () => { store.set({ disclosureSeen: true }); return true; });
  h("log", fromBar, (m) => { console.log("[bar]", m); return true; });
  const fromCard = (e) => cardWin && e.sender === cardWin.webContents;
  h("card-resize", fromCard, (hgt) => { cardH = Math.max(120, Math.min(900, Math.round(Number(hgt) || 200))); if (cardWin.isVisible()) placeCard(); return true; });
  h("tasks-resize", (e) => tasksWin && e.sender === tasksWin.webContents, (hgt) => { tasksH = Math.max(80, Math.min(460, Math.round(Number(hgt) || 160))); if (tasksWin.isVisible()) placeTasks(); return true; });
  h("card-close", fromCard, () => { cardWin.hide(); return true; });
  const fromBubble = (e) => bubbleWin && e.sender === bubbleWin.webContents;
  h("bubble-resize", fromBubble, (hgt) => { bubbleH = Math.max(60, Math.min(540, Math.round(Number(hgt) || 150))); if (bubbleWin.isVisible()) placeBubble(); return true; });
  h("bubble-close", fromBubble, () => { talkState = null; hideBubble(); return true; });
  h("bubble-pick", fromBubble, (i) => {
    const opt = talkState && talkState.options[Number(i)];
    if (!opt) return false;
    handleRun(talk.requestFor(opt, talkState.then, { spotify: hasSpotify(index.apps) }), "text");
    return true;
  });
  h("card-copy", fromCard, (t) => { clipboard.writeText(String(t || "").slice(0, 20000)); return true; });
  ipcMain.handle("recorder-done", (e, res) => {
    if (recordDone && e.sender === recordDone.win.webContents) recordDone.resolve(res && typeof res === "object" ? res : { ok: false, error: "No recording." });
    return true;
  });
  ipcMain.handle("camera-frame", (e, res) => {
    if (cameraDone && e.sender === cameraDone.win.webContents) {
      const ok = res && res.ok && typeof res.jpeg === "string" && res.jpeg.length < 8e6;
      cameraDone.resolve(ok ? { ok: true, jpeg: res.jpeg } : { ok: false, cancelled: !!(res && res.cancelled), error: res && res.error });
    }
    return true;
  });
  h("confirm-answer", fromConfirm, (yes) => { answerConfirm(yes === true); return true; });
  h("confirm-resize", fromConfirm, (hgt) => {
    confirmH = Math.max(120, Math.min(420, Math.round(Number(hgt) || 180)));
    if (onConfirmResize) onConfirmResize();
    else if (pendingConfirm) placeConfirm(pendingConfirm.req); // grew while shown: keep it inside the screen
    return true;
  });
}
