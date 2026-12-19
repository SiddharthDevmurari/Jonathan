// Open ANY app by name:
//   1. already open?          → switch to its window
//   2. in the Start menu index → launch through shell:AppsFolder (fuzzy match: "my asus", "armory crate", "vs code")
//   3. a well-known website    → open it in the browser (YouTube, Gmail, WhatsApp Web if the app is missing…)
//   4. otherwise               → move to the taskbar search box, type the name, READ the best match, open it
//                                only if it really matches, else say what was found instead.
"use strict";
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[™®©]/g, "")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .trim();
}
const compact = (s) => norm(s).replace(/ /g, "");

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// Spoken / short names → what the Start menu calls them.
const ALIASES = {
  chrome: "google chrome", "google chrome": "google chrome", edge: "microsoft edge", firefox: "firefox",
  browser: "google chrome", "internet": "google chrome",
  files: "file explorer", "file manager": "file explorer", explorer: "file explorer", "my computer": "file explorer",
  "this pc": "file explorer", folder: "file explorer", folders: "file explorer",
  calc: "calculator", calculater: "calculator", setting: "settings", "control panel": "control panel",
  store: "microsoft store", "play store": "microsoft store", "app store": "microsoft store",
  "vs code": "visual studio code", vscode: "visual studio code", code: "visual studio code",
  cmd: "command prompt", "command line": "command prompt", terminal: "terminal", powershell: "windows powershell",
  ppt: "powerpoint", "power point": "powerpoint", "ms word": "word", "ms excel": "excel",
  "snipping": "snipping tool", "screenshot tool": "snipping tool", alarm: "clock", alarms: "clock", timer: "clock",
  "armoury": "armoury crate", "armory": "armoury crate", "armory crate": "armoury crate", "armoury create": "armoury crate",
  "armory create": "armoury crate", "my asus": "myasus", "asus app": "myasus", "asus": "myasus",
  "task manager": "task manager", "recycle bin": "recycle bin", photo: "photos", pictures: "photos",
  "whats app": "whatsapp", watsapp: "whatsapp", whatsap: "whatsapp", "telegram desktop": "telegram",
  "ms teams": "microsoft teams", teams: "microsoft teams", mail: "outlook", email: "outlook",
};

// Websites people call "apps". Used when no installed app matches.
const WEB = {
  youtube: "https://www.youtube.com", yt: "https://www.youtube.com", gmail: "https://mail.google.com",
  whatsapp: "https://web.whatsapp.com", "whatsapp web": "https://web.whatsapp.com",
  instagram: "https://www.instagram.com", insta: "https://www.instagram.com", facebook: "https://www.facebook.com",
  twitter: "https://x.com", x: "https://x.com", chatgpt: "https://chatgpt.com", claude: "https://claude.ai",
  gemini: "https://gemini.google.com", google: "https://www.google.com", netflix: "https://www.netflix.com",
  amazon: "https://www.amazon.in", flipkart: "https://www.flipkart.com", linkedin: "https://www.linkedin.com",
  github: "https://github.com", maps: "https://maps.google.com", "google maps": "https://maps.google.com",
  spotify: "https://open.spotify.com", telegram: "https://web.telegram.org", "google drive": "https://drive.google.com",
  drive: "https://drive.google.com", "google docs": "https://docs.google.com", docs: "https://docs.google.com",
  "google sheets": "https://sheets.google.com", sheets: "https://sheets.google.com", "google meet": "https://meet.google.com",
  meet: "https://meet.google.com", "google calendar": "https://calendar.google.com", hotstar: "https://www.hotstar.com",
  "jio hotstar": "https://www.hotstar.com", "prime video": "https://www.primevideo.com", reddit: "https://www.reddit.com",
  zomato: "https://www.zomato.com", swiggy: "https://www.swiggy.com", "outlook web": "https://outlook.live.com",
  discord: "https://discord.com/app", pinterest: "https://www.pinterest.com", wikipedia: "https://www.wikipedia.org",
};

const JUNK = /\b(uninstall|uninstaller|readme|read me|help|documentation|manual|release notes|website|license|notice|support|repair|debug|command line client)\b/;

/** How well does a spoken name match an app name? 0..1 */
function score(query, name) {
  const qn = norm(query), nn = norm(name);
  const qc = qn.replace(/ /g, ""), nc = nn.replace(/ /g, "");
  if (!qc || !nc) return 0;
  let s = 0;
  if (qc === nc) s = 1;
  else {
    if (nc.startsWith(qc) && qc.length >= 3) s = Math.max(s, 0.72 + 0.23 * (qc.length / nc.length));
    if (qc.startsWith(nc) && nc.length >= 4) s = Math.max(s, 0.7 + 0.2 * (nc.length / qc.length));
    const qt = qn.split(" "), nt = nn.split(" ");
    if (qt.every((t) => nt.some((u) => u === t || (t.length >= 3 && u.startsWith(t)))))
      s = Math.max(s, 0.78 + 0.17 * (qt.length / nt.length));
    if (nt.length >= 2 && qc.length >= 2 && nt.map((t) => t[0]).join("") === qc) s = Math.max(s, 0.86);
    if (qc.length >= 4 && nc.includes(qc)) s = Math.max(s, 0.68 + 0.2 * (qc.length / nc.length));
    const sim = 1 - lev(qc, nc) / Math.max(qc.length, nc.length);
    if (sim >= 0.66) s = Math.max(s, sim * 0.95);
  }
  if (JUNK.test(nn) && !JUNK.test(qn)) s *= 0.55;
  return Math.min(1, s);
}

function cleanQuery(q) {
  return norm(q)
    .replace(/^(the|my app|app)\s+/, "")
    .replace(/\s+(app|application|wala app|wala|waala|program|software|ko|ka)$/g, "")
    .trim();
}

function queriesFor(name) {
  const q = cleanQuery(name);
  const out = [q];
  if (ALIASES[q] && ALIASES[q] !== q) out.push(ALIASES[q]);
  return out;
}

/** Rank installed apps for a spoken name. */
function rank(name, apps) {
  const qs = queriesFor(name);
  const scored = apps.map((a) => ({ ...a, score: Math.max(...qs.map((q) => score(q, a.name))) }));
  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  return scored.filter((a) => a.score > 0.45).slice(0, 6);
}

/** Pick a winner only when it is clearly the right one. */
function decide(ranked) {
  if (!ranked.length) return null;
  const [a, b] = ranked;
  const gap = b ? a.score - b.score : 1;
  if (a.score >= 0.97) return a;
  if (b && b.score >= 0.78 && gap < 0.1) return null; // e.g. "mysql": Shell, Workbench, Installer…
  if (a.score >= 0.82 && gap >= 0.04) return a;
  if (a.score >= 0.72 && gap >= 0.1) return a;
  return null;
}

class AppIndex {
  constructor({ cacheFile, log = () => {} } = {}) {
    this.cacheFile = cacheFile;
    this.log = log;
    this.apps = [];
    this.loadedAt = 0;
    this.loading = null;
    if (cacheFile && fs.existsSync(cacheFile)) {
      try {
        const c = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        this.apps = c.apps || [];
        this.loadedAt = c.at || 0;
      } catch {}
    }
  }

  refresh() {
    if (this.loading) return this.loading;
    this.loading = new Promise((resolve) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command",
          "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"],
        { windowsHide: true, maxBuffer: 8 << 20, timeout: 20000 },
        (err, stdout) => {
          this.loading = null;
          if (err) { this.log("app index failed: " + err.message); return resolve(this.apps); }
          try {
            let list = JSON.parse(stdout);
            if (!Array.isArray(list)) list = [list];
            this.apps = list.filter((a) => a && a.Name && a.AppID).map((a) => ({ name: a.Name, appId: a.AppID }));
            this.loadedAt = Date.now();
            if (this.cacheFile) {
              fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
              fs.writeFileSync(this.cacheFile, JSON.stringify({ at: this.loadedAt, apps: this.apps }));
            }
          } catch (e) { this.log("app index parse failed: " + e.message); }
          resolve(this.apps);
        },
      );
    });
    return this.loading;
  }

  async ready() {
    if (!this.apps.length) await this.refresh();
    else if (Date.now() - this.loadedAt > 6 * 3600e3) this.refresh();
    return this.apps;
  }
}

/** Title tail: "Untitled - Notepad" → "Notepad", "Inbox - Gmail - Google Chrome" → "Google Chrome". */
function titleTail(title) {
  const parts = String(title || "").split(/\s[-–—|]\s/);
  return parts[parts.length - 1];
}

class AppOpener {
  constructor({ hand, index, ui = {}, dryRun = () => false, log = () => {}, pressEscape = null }) {
    this.hand = hand;
    this.pressEscape = pressEscape || (() => this.hand.call("keys", { vks: [0x1b] }));
    this.index = index;
    this.ui = ui;
    this.dryRun = dryRun;
    this.log = log;
  }

  status(t) { if (this.ui.status) this.ui.status(t); }

  async windows() {
    const r = await this.hand.call("windows");
    return r.windows;
  }

  matchWindow(name, wins, appName) {
    const qs = queriesFor(name);
    if (appName) qs.push(appName);
    let best = null;
    for (const w of wins) {
      if (/^(jonathan|electron)$/i.test(w.process)) continue;
      const s = Math.max(...qs.map((q) => Math.max(score(q, w.process), score(q, titleTail(w.title)))));
      if (!best || s > best.s) best = { w, s };
    }
    return best && best.s >= 0.85 ? best.w : null;
  }

  async waitForWindow(before, wanted, ms = 12000) {
    const t0 = Date.now();
    let fresh = null;
    while (Date.now() - t0 < ms) {
      await sleep(300);
      const wins = await this.windows();
      const news = wins.filter((w) => !before.has(w.hwnd));
      const m = this.matchWindow(wanted, news.length ? news : wins);
      if (m) return m;
      if (news.length && !fresh) fresh = news[0];
      if (fresh && Date.now() - t0 > 2500) return fresh; // a new window appeared, even if its title is unusual
    }
    return null;
  }

  async focus(w) {
    const r = await this.hand.call("focus", { hwnd: w.hwnd });
    return r.window;
  }

  /** Returns a plain result object for the model and the user. */
  async open(name) {
    const want = cleanQuery(name);
    if (!want) return { ok: false, error: "Which app? The name was empty." };
    const apps = await this.index.ready();
    const ranked = rank(want, apps);
    const pick = decide(ranked);

    // 1. Already open → switch to it.
    const wins = await this.windows();
    const open = this.matchWindow(want, wins, pick && pick.name);
    if (open) {
      if (this.dryRun()) return { ok: true, how: "switched (dry run)", window: open.title };
      this.status(`Switching to ${titleTail(open.title)}`);
      const w = await this.focus(open);
      return { ok: true, how: "switched to the open window", window: w.title, process: w.process };
    }
    const before = new Set(wins.map((w) => w.hwnd));

    // 2. Installed app.
    if (pick) {
      if (this.dryRun()) return { ok: true, how: "would launch (dry run)", app: pick.name };
      this.status(`Opening ${pick.name}`);
      await this.hand.call("launch", { appId: pick.appId });
      const w = await this.waitForWindow(before, pick.name);
      if (w) {
        const f = await this.focus(w).catch(() => w);
        return { ok: true, how: "launched", app: pick.name, window: f.title };
      }
      return { ok: true, how: "launched", app: pick.name, note: "No window confirmed yet; it may still be loading. Look at the screen." };
    }

    // 3. A website people call an app.
    const webKey = [want, ALIASES[want]].find((k) => k && WEB[k]);
    if (webKey && !(ranked[0] && ranked[0].score >= 0.72)) {
      const url = WEB[webKey];
      if (this.dryRun()) return { ok: true, how: "would open website (dry run)", url };
      this.status(`${want} isn't installed — opening ${url}`);
      await this.hand.call("launch", { target: url });
      await sleep(1200);
      return { ok: true, how: "not installed as an app, opened the website instead", url };
    }

    // 4. Windows search, visibly, checking the result before opening it.
    if (ranked.length && ranked[0].score >= 0.6) {
      // Close but ambiguous: let the caller choose rather than guessing.
      if (ranked[1] && ranked[0].score - ranked[1].score < 0.04)
        return { ok: false, ambiguous: true, error: `"${name}" matches several apps.`, candidates: ranked.slice(0, 4).map((a) => a.name) };
    }
    return this.searchAndOpen(want, before, ranked);
  }

  /**
   * Visibly use the taskbar search: click it, type the query, read the results.
   * Presses Enter only if accept(label, fullName) says the top result is the right thing
   * (and it isn't a web result); otherwise Esc. Returns { ok, label, seen }.
   */
  async searchFor(query, accept) {
    this.status(`Searching Windows for "${query}"`);
    const tb = await this.hand.call("taskbarSearch").catch(() => ({}));
    if (tb.rect) {
      const [x, y, w, h] = tb.rect;
      const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
      if (this.ui.buddy) this.ui.buddy({ x: cx, y: cy, state: "acting", label: "Search" });
      await this.hand.call("click", { x: cx, y: cy, ms: 260 });
    } else {
      await this.hand.call("keys", { vks: [0x5b] });
    }
    await sleep(750);
    await this.hand.call("type", { text: query, delay: 18 });
    await sleep(1300);
    const res = await this.hand.call("searchResults", { timeout: 2500 }).catch(() => ({}));
    const items = (res.items || [])
      .filter((i) => i.role === "listitem" || i.role === "button")
      .map((i) => ({ ...i, label: i.name.split(/,\s/)[0] }));
    const first = items[0];
    if (first && accept(first.label, first.name) && !/\b(web|search the web|see web results)\b/i.test(first.name)) {
      this.status(`Found ${first.label} — opening`);
      await this.hand.call("keys", { vks: [0x0d] });
      return { ok: true, label: first.label, seen: items.slice(0, 4).map((i) => i.label) };
    }
    await this.pressEscape();
    return { ok: false, seen: items.slice(0, 4).map((i) => i.label) };
  }

  async searchAndOpen(want, before, ranked = []) {
    // An app name is a few words. A whole sentence ("whatsapp web on chrome") is a task, not a name.
    if (want.split(/\s+/).length > 3 || /\b(on|in|with|using|and|then|me|mein|pe|par|for|to|ko)\b/i.test(want))
      return { ok: false, error: `"${want}" doesn't look like an app name.`, hint: "Work out which app or website is meant, then open_app with just its name, or open_url." };
    if (this.dryRun()) return { ok: true, how: "would search Windows (dry run)", query: want };
    const r = await this.searchFor(want, (label) => Math.max(...queriesFor(want).map((q) => score(q, label))) >= 0.62);
    if (r.ok) {
      const w = await this.waitForWindow(before, r.label);
      this.index.refresh(); // it may be newly installed
      return { ok: true, how: "found through Windows search", app: r.label, window: w ? w.title : undefined };
    }
    return {
      ok: false,
      error: `Couldn't find an app called "${want}" on this PC.`,
      searchShowed: r.seen,
      similarInstalled: ranked.slice(0, 3).map((a) => a.name),
      hint: "Ask the user which app they mean, or open its website with open_url if it has one.",
    };
  }
}

module.exports = { AppIndex, AppOpener, score, rank, decide, cleanQuery, norm, WEB, ALIASES, titleTail };
