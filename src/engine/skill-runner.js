// Runs the skills from skills.js for the agent: deep links, Windows APIs and the file system,
// with the same step display, trace, safety questions and "did the screen react?" checks as any action.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const S = require("./skills");
const files = require("./files");
const schedule = require("./schedule");
const { voiceAnswer } = require("./safety");
const { hasSpotify } = require("./talk");
const { whenText, guestList } = require("./google");

const sleep = S.sleep;
const EXE = { chrome: "chrome.exe", msedge: "msedge.exe", edge: "msedge.exe", firefox: "firefox.exe", brave: "brave.exe" };
const BROWSER = /^(chrome|msedge|firefox|brave)$/i;
const STICKY_ID = "Microsoft.MicrosoftStickyNotes_8wekyb3d8bbwe!App";

function label(name, a) {
  switch (name) {
    case "maps": return a.action === "directions" ? `Directions to ${a.destination}` : `Find “${a.query}” on Maps`;
    case "calendar": return a.action === "create" ? `New event “${a.title}”` : a.action === "search" ? `Search calendar for “${a.query}”` : `Open calendar (${a.action}${a.date ? " " + a.date : ""})`;
    case "media": return a.action === "play" ? `Play “${a.query}”${a.app ? " on " + a.app : ""}` : `Media: ${a.action}`;
    case "system": return a.value !== undefined ? `Set ${a.setting} to ${a.value}` : `System: ${a.setting.replace(/_/g, " ")}${a.state ? " " + a.state : ""}`;
    case "files": return `${a.action.replace("_", " ")} ${a.name || ""}${a.to ? " → " + a.to : ""}${a.new_name ? " → " + a.new_name : ""}`.trim();
    case "write_note": return `Write a note in ${a.app}`;
    case "code_editor": return `Open ${a.name ? a.name + " in " : ""}${S.EDITOR_NAME[a.app]}`;
    case "ask_claude": return `Ask Claude: “${a.prompt.slice(0, 40)}${a.prompt.length > 40 ? "…" : ""}”`;
    case "plan_schedule": return `Plan “${a.goal.slice(0, 40)}” (${a.start_date} → ${a.end_date})`;
    case "standing_rule": return a.action === "list" ? "List standing rules" : `${a.action === "add" ? "Add" : "Remove"} rule: “${a.phrase}” approves`;
    case "capture": return a.what === "element" ? `Capture element ${a.element}` : `Capture the ${a.what}`;
    case "record": return `Record ${a.seconds} s of the ${a.what}`;
    case "attach_file": return `Attach ${a.name === "last" ? "the last capture" : a.name}`;
    case "look_camera": return `Look through the camera`;
    case "edit_text": return `Rewrite: ${a.instruction.slice(0, 40)}${a.instruction.length > 40 ? "…" : ""}`;
    case "drive": return { upload: `Upload ${a.name} to Drive`, create_doc: `New Google Doc “${a.title}”`, find: `Find “${a.name || ""}” in Drive`, open: `Open ${a.name} from Drive`,
      rename: `Rename ${a.name} → ${a.new_name}`, move: `Move ${a.name} → ${a.to}`, share: `Share ${a.name} with ${a.email}`, trash: `Move ${a.name} to Drive's bin` }[a.action] || "Google Drive";
    case "gmail": return a.view === "search" ? `Search Gmail for “${a.query}”` : `Open Gmail ${a.view}`;
    default: return name;
  }
}

/** @returns {Promise<{result:object, bigChange?:boolean, final?:object}>} */
async function runSkill(ag, name, a, obs) {
  const t = ag.task;
  if (a.plan_step) ag.ui.plan({ current: a.plan_step });
  const text = label(name, a);
  const stepId = ++t.steps;
  ag.ui.step({ id: stepId, label: text, state: "now" });
  const t0 = Date.now();
  if (ag.settings.dryRun) {
    ag.ui.step({ id: stepId, label: text, state: "done", ms: 0 });
    ag.trace("skill", { name, args: brief(a), dryRun: true });
    return { result: { ok: true, dryRun: true, note: `Practice mode: would ${text}. Nothing changed on screen; continue as if it worked.` } };
  }
  let r;
  try {
    r = await SKILL[name](ag, a, obs, { stepId, text });
  } catch (e) {
    if (ag.controller.signal.aborted) throw e;
    r = { ok: false, error: String((e && e.message) || e).slice(0, 300) };
  }
  ag.check();
  const big = !!r.big, final = r.final;
  delete r.big; delete r.final;
  ag.ui.step({ id: stepId, label: text, state: r.ok === false ? "blocked" : "done", ms: Date.now() - t0 });
  ag.trace("skill", { name, args: brief(a), ok: r.ok !== false, ms: Date.now() - t0, error: r.error });
  if (r.ok !== false && t) t.lastCursor = null;
  return { result: r, bigChange: big, final };
}

function brief(a) {
  const o = { ...a };
  for (const k of ["text", "prompt", "details"]) if (o[k]) o[k] = String(o[k]).slice(0, 60) + (o[k].length > 60 ? "…" : "");
  return o;
}

// ------------------------------------------------------------------ shared steps
function browserExe(ag, obs) {
  const said = /\b(chrome|edge|firefox|brave)\b/i.exec((ag.task && ag.task.text) || "");
  if (said) return EXE[said[1].toLowerCase()];
  const open = ((obs && obs.windows) || []).map((w) => String(w.process).toLowerCase()).find((p) => BROWSER.test(p));
  return open ? EXE[open] : "chrome.exe";
}

async function waitFront(ag, re, ms = 4000) {
  const end = Date.now() + ms;
  let w = null;
  while (Date.now() < end) {
    ag.check();
    w = await ag.hand.call("foreground").then((r) => r.window).catch(() => null);
    if (w && (re.test(w.process || "") || re.test(w.title || ""))) return w;
    await sleep(120);
  }
  return null;
}

/** Open a link: in the tab where that site is already open (address bar + paste), else in a new browser tab. */
async function openWeb(ag, url, site, obs) {
  const before = await ag.thumb();
  let how = "";
  if (site) {
    const m = await ag.matchTab(site).catch(() => null);
    if (m && m.ok && m.best.s >= 0.8) {
      const sw = await ag.switchTab(site).catch(() => null);
      const front = sw && sw.ok ? await waitFront(ag, new RegExp("^" + String(sw.browser).replace(/\W/g, "") + "$", "i"), 1500) : null;
      if (front) {
        await ag.hand.call("keys", { vks: [0x11, 0x4c] }); // Ctrl+L: the address bar
        await sleep(120);
        await ag.hand.call("paste", { text: url, enter: true });
        how = `in the ${sw.tab} tab that was already open`;
      }
    }
  }
  if (!how) {
    const exe = browserExe(ag, obs);
    if (exe && /^https?:/i.test(url)) {
      try { await ag.hand.call("launch", { target: exe, args: url }); how = "in a new browser tab"; } catch { /* that browser isn't installed */ }
    }
    if (!how) { await ag.hand.call("launch", { target: url }); how = "in the default browser"; }
  }
  const v = await ag.waitScreen(before, null, null, { maxMs: 2500, settleMs: 2000, stableMs: 300 });
  return { how, changed: v.full.cells >= 2 };
}

async function gmailAccount(ag) {
  const tab = await ag.matchTab("gmail").catch(() => null);
  if (!tab || !tab.ok) return "";
  const m = /([^\s()<>]+@[^\s()<>]+\.[a-z]{2,})/i.exec(tab.best.t);
  return m ? m[1] : "";
}

// ------------------------------------------------------------------ skills
const SKILL = {
  async maps(ag, a, obs) {
    const w = await openWeb(ag, S.mapsUrl(a), S.SITE_OF.maps, obs);
    const dir = a.action === "directions";
    return {
      ok: true, big: true, opened: dir ? `directions to ${a.destination}` : a.query, how: w.how,
      summary: dir ? `Here's the route to ${a.destination} on Google Maps.` : `Here's “${a.query}” on Google Maps.`,
      next: dir
        ? "The route is on screen. Read the travel time and distance from the screenshot (or read_page) and give them in done. Don't press Start."
        : "The places are on screen. Answer from the screenshot or read_page (name, rating, distance, open now). If the user asked to open one, click it. Then done.",
    };
  },

  async calendar(ag, a, obs) {
    // Signed in with Calendar allowed: talk to Google's API directly. Any API trouble falls back to the website.
    const g = calendarApi(ag);
    if (g) {
      try { return await calendarByApi(ag, g, a); } catch (e) {
        if (ag.controller.signal.aborted) throw e;
        ag.trace("google-calendar-error", { action: a.action, error: String((e && e.message) || e).slice(0, 200) });
      }
    }
    const w = await openWeb(ag, S.calendarUrl(a), S.SITE_OF.calendar, obs);
    const next = {
      create: "The new-event form is open and filled in, NOT saved yet. Check title, date and time on the screenshot, then click Save." +
        (a.guests ? " Google then asks whether to send invitations to the guests: that click sends emails (set effect send)." : "") + " Then done.",
      day: "Read the events (read_page or the screenshot) and show_answer them in time order with times. If there are none, say so in done.",
      week: "Read the week's events (read_page or the screenshot) and show_answer them by day. If there are none, say so in done.",
      search: "Read the matching events from the screen and answer, or open the one the user meant.",
    }[a.action];
    return { ok: true, big: true, how: w.how, summary: a.action === "create" ? `The event “${a.title}” is ready: check it and press Save.` : "Here's your calendar.", next };
  },

  async drive(ag, a, obs) {
    // Files Jonathan put in Drive: Google's API, exact and fast. Anything else (or no sign-in): Drive in the browser.
    const g = driveApi(ag);
    if (g) {
      try {
        const r = await driveByApi(ag, g, a, obs);
        if (r) return r;
      } catch (e) {
        if (ag.controller.signal.aborted) throw e;
        if (e && e.local) return { ok: false, error: e.message };
        ag.trace("google-drive-error", { action: a.action, error: String((e && e.message) || e).slice(0, 200) });
      }
    }
    return driveOnScreen(ag, a, obs);
  },

  async media(ag, a, obs) {
    const keys = { pause: 0xb3, resume: 0xb3, next: 0xb0, previous: 0xb1 }[a.action];
    if (keys) {
      await ag.hand.call("keys", { vks: [keys] });
      return { ok: true, summary: { pause: "Paused.", resume: "Playing.", next: "Next track.", previous: "Previous track." }[a.action] };
    }
    const installed = hasSpotify(ag.index && ag.index.apps);
    const app = a.app || (installed ? "spotify" : "youtube"); // no app named: the Spotify app if installed, else YouTube
    const spotifyApp = app === "spotify" && installed;
    const url = S.mediaUrl({ ...a, app }, { spotifyApp });
    let how;
    if (spotifyApp) {
      const before = await ag.thumb();
      await ag.hand.call("launch", { target: url });
      await ag.waitScreen(before, null, null, { maxMs: 3000, settleMs: 2000, stableMs: 300 });
      how = "in the Spotify app";
    } else how = (await openWeb(ag, url, { youtube: "youtube", ytmusic: "youtube music", spotify: "spotify" }[app], obs)).how;
    const next = {
      youtube: "Search results are open. Click the first real video (skip ads, 'Sponsored', Shorts and channels) to play it, then done.",
      ytmusic: "Search results are open. Click the top song result to play it, then done.",
      spotify: spotifyApp ? "Spotify search is open. Double-click the first song in the results, then done." : "Spotify search is open. Click the top result's play button (or the first song), then done. If Spotify asks to log in, tell the user.",
    }[app];
    return { ok: true, big: true, how, summary: `Searching “${a.query}”.`, next };
  },

  async system(ag, a) {
    const h = ag.hand;
    switch (a.setting) {
      case "volume": {
        const r = await h.call("volume", a.value !== undefined ? { level: a.value } : {});
        return a.value !== undefined ? { ok: true, level: r.level, summary: `Volume set to ${r.level}%.` } : { ok: true, level: r.level, muted: r.muted, answer: `Volume is ${r.level}%${r.muted ? " (muted)" : ""}.`, summary: `Volume is ${r.level}%${r.muted ? ", muted" : ""}.` };
      }
      case "mute":
      case "unmute": {
        const r = await h.call("volume", { mute: a.setting === "mute" });
        return { ok: true, muted: r.muted, summary: r.muted ? "Muted." : `Unmuted, volume ${r.level}%.` };
      }
      case "brightness": {
        const get = "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness";
        const set = a.value !== undefined
          ? `Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1 | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]${a.value}} | Out-Null; `
          : "";
        try {
          const out = await S.run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", set + get], 10000);
          const level = parseInt(out, 10);
          return a.value !== undefined ? { ok: true, level, summary: `Brightness set to ${level}%.` } : { ok: true, level, answer: `Brightness is ${level}%.`, summary: `Brightness is ${level}%.` };
        } catch {
          return { ok: false, error: "This screen's brightness can't be set by software (an external monitor?). Use its buttons, or system display to open Display settings." };
        }
      }
      case "dark_mode":
      case "light_mode": {
        const r = await h.call("theme", { dark: a.setting === "dark_mode" });
        return { ok: true, dark: r.dark, summary: r.dark ? "Dark mode is on." : "Light mode is on." };
      }
      case "battery": {
        const p = await h.call("power");
        if (!p.hasBattery) return { ok: true, answer: "This PC has no battery; it runs on mains power.", summary: "No battery on this PC." };
        const left = p.minutesLeft > 0 ? `, about ${Math.floor(p.minutesLeft / 60)} h ${p.minutesLeft % 60} min left` : "";
        const s = `Battery is at ${p.percent}%${p.plugged ? ", charging" : left}.`;
        return { ok: true, percent: p.percent, plugged: p.plugged, answer: s, summary: s };
      }
      case "screenshot": {
        const pics = (files.knownFolders().pictures || [])[0] || path.join(os.homedir(), "Pictures");
        const d = new Date();
        const file = path.join(pics, "Screenshots", `Jonathan ${S.ymd(d)} ${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}.png`);
        await h.call("saveScreenshot", { path: file });
        return { ok: true, saved: files.shortPath(file), summary: `Saved a screenshot to ${files.shortPath(file)}.` };
      }
      default: {
        const page = S.SETTINGS_PAGES[a.setting];
        const before = await ag.thumb();
        await h.call("launch", { target: "ms-settings:" + page });
        await ag.waitScreen(before, null, null, { maxMs: 2500, settleMs: 1500, stableMs: 300 });
        const what = a.setting.replace(/_/g, " ");
        return {
          ok: true, big: true, summary: `Opened ${what} settings.`,
          next: a.state
            ? `The ${what} page is open. Look at its toggle: if it is already ${a.state}, call done; otherwise click it once, check it changed, then done.`
            : "The page is open. Do the rest of the request there, or done.",
        };
      }
    }
  },

  async files(ag, a, obs) {
    const h = ag.hand;
    if (a.action === "find") {
      const r = await files.findFile(a.name, hintOf(a.folder));
      const dir = S.findFolder(a.name);
      const list = r.candidates.map((c) => files.shortPath(c.path));
      if (dir) list.unshift(files.shortPath(dir) + " (folder)");
      if (!list.length) return { ok: false, error: `Nothing called "${a.name}" in ${r.searched}.` };
      return { ok: true, found: list, answer: list.slice(0, 6).join("\n"), summary: list.length === 1 ? `Found it: ${list[0]}.` : `Found ${list.length}: ${list.slice(0, 3).join(", ")}.` };
    }
    if (a.action === "new_folder") {
      const dir = S.folderPath(a.folder) || (files.knownFolders().desktop || [])[0];
      if (!dir || !S.insideUser(dir)) return { ok: false, error: "I can only make folders inside your own folders (Desktop, Documents…)." };
      const p = path.join(dir, a.name);
      if (fs.existsSync(p)) return { ok: false, error: `"${files.shortPath(p)}" already exists.` };
      fs.mkdirSync(p);
      return { ok: true, created: files.shortPath(p), summary: `Made the folder ${files.shortPath(p)}.` };
    }
    const found = await resolvePath(ag, a);
    if (!found.ok) return found;
    const p = found.path, short = files.shortPath(p);
    if (a.action === "show") {
      const before = await ag.thumb();
      await h.call("launch", { target: "explorer.exe", args: `/select,"${p}"` });
      await ag.waitScreen(before, null, null, { maxMs: 2500, settleMs: 1500, stableMs: 300 });
      return { ok: true, big: true, shown: short, summary: `Here's ${path.basename(p)} in File Explorer.` };
    }
    if (!S.insideUser(p) || S.isRootFolder(p)) return { ok: false, error: `I won't ${a.action} "${short}": I only change files inside your own folders, and never the main folders themselves.` };
    switch (a.action) {
      case "rename": {
        let nn = a.new_name;
        if (fs.statSync(p).isFile() && !path.extname(nn) && path.extname(p)) nn += path.extname(p);
        const dest = path.join(path.dirname(p), nn);
        if (fs.existsSync(dest)) return { ok: false, error: `"${files.shortPath(dest)}" already exists.` };
        fs.renameSync(p, dest);
        return { ok: true, renamed: files.shortPath(dest), summary: `Renamed it to ${nn}.` };
      }
      case "copy":
      case "move": {
        const to = S.folderPath(a.to);
        if (!to) return { ok: false, error: `I don't know the folder "${a.to}". Say desktop, downloads, documents… or a full path.` };
        if (!S.insideUser(to)) return { ok: false, error: "I only copy or move into your own folders." };
        if (path.resolve(path.dirname(p)).toLowerCase() === path.resolve(to).toLowerCase() && a.action === "move") return { ok: true, summary: `${path.basename(p)} is already in ${files.shortPath(to)}.` };
        const dest = S.freeName(to, path.basename(p));
        if (a.action === "copy") fs.cpSync(p, dest, { recursive: true, errorOnExist: true });
        else {
          try { fs.renameSync(p, dest); }
          catch (e) { if (e.code !== "EXDEV") throw e; fs.cpSync(p, dest, { recursive: true, errorOnExist: true }); fs.rmSync(p, { recursive: true }); }
        }
        return { ok: true, [a.action === "copy" ? "copied" : "moved"]: files.shortPath(dest), summary: `${a.action === "copy" ? "Copied" : "Moved"} ${path.basename(p)} to ${files.shortPath(to)}.` };
      }
      case "zip": {
        const base = fs.statSync(p).isFile() ? path.basename(p, path.extname(p)) : path.basename(p);
        const dest = S.freeName(path.dirname(p), base + ".zip");
        const q = (s) => "'" + s.replace(/'/g, "''") + "'";
        await S.run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Compress-Archive -LiteralPath ${q(p)} -DestinationPath ${q(dest)}`], 120000);
        return { ok: true, zipped: files.shortPath(dest), summary: `Zipped it: ${files.shortPath(dest)}.` };
      }
      case "delete": {
        ag.ui.buddy({ state: "waiting" });
        ag.trace("confirm", { kind: "delete", summary: short });
        const yes = await ag.confirm({
          kind: "delete", title: "Move to Recycle Bin?", summary: `Move “${short}” to the Recycle Bin?`,
          reason: "You can restore it from the Recycle Bin.", app: "File Explorer", voiceOk: false, yesLabel: "Yes, delete", noLabel: "Keep it",
        });
        ag.trace("confirmed", { yes });
        ag.check();
        if (!yes) return { ok: false, declined: true, error: "The user said no. Don't delete it. Call done.", final: { ok: false, summary: "Okay, I kept it." } };
        await h.call("recycle", { path: p });
        return { ok: true, recycled: short, summary: `Moved ${path.basename(p)} to the Recycle Bin.` };
      }
    }
    return { ok: false, error: "Unknown files action." };
  },

  async write_note(ag, a) {
    const h = ag.hand;
    const before = await ag.thumb();
    let re;
    if (a.app === "sticky") {
      re = /^microsoft\.notes$|sticky notes/i;
      await h.call("launch", { appId: STICKY_ID });
    } else {
      re = a.app === "notepad" ? /^notepad$/i : /^onenote$/i;
      const r = await ag.opener.open(a.app === "notepad" ? "notepad" : "onenote");
      if (r.ok === false) return r;
    }
    const w = await waitFront(ag, re, 6000);
    if (!w) return { ok: false, error: `${a.app} didn't come to the front, so I didn't type anything.` };
    await sleep(a.app === "notepad" ? 150 : 500);
    await h.call("keys", { vks: [0x11, 0x4e] }); // Ctrl+N: a new tab / note / page
    await sleep(a.app === "notepad" ? 350 : 800);
    const still = await waitFront(ag, re, 1500);
    if (!still) return { ok: false, error: `The ${a.app} window lost focus, so I didn't type anything.` };
    if (a.app === "onenote") {
      const [first, ...rest] = String(a.text).split(/\r?\n/);
      await h.call("paste", { text: first, enter: rest.length > 0 });
      if (rest.length) await h.call("paste", { text: rest.join("\n") });
    } else await h.call("paste", { text: a.text });
    await ag.waitScreen(before, null, null, { maxMs: 800, settleMs: 600, stableMs: 150 });
    const where = { notepad: "a new Notepad tab", sticky: "a new sticky note", onenote: "a new OneNote page" }[a.app];
    return { ok: true, big: true, summary: `Wrote it in ${where}.`, next: "Check the text on the screenshot, then done. Don't save or close anything unless the user asked." };
  },

  async code_editor(ag, a) {
    const exe = S.editorExe(a.app);
    if (!exe) {
      const have = ["vscode", "cursor", "antigravity"].filter((x) => x !== a.app && S.editorExe(x)).map((x) => S.EDITOR_NAME[x]);
      return { ok: false, error: `${S.EDITOR_NAME[a.app]} isn't installed on this PC.${have.length ? ` Installed: ${have.join(", ")}. Ask the user if one of those is fine.` : ""}` };
    }
    let target = null;
    if (a.name) {
      if (path.isAbsolute(a.name) && fs.existsSync(a.name)) target = a.name;
      else target = S.findFolder(a.name);
      if (!target) {
        const r = await files.findFile(a.name);
        if (r.best) target = r.best.path;
      }
      if (!target) return { ok: false, error: `No folder or file called "${a.name}" in Desktop, Documents, Downloads or your home folder. ask_user for the exact name or path.` };
    }
    const before = await ag.thumb();
    const args = !target ? "" : a.line && fs.statSync(target).isFile() ? `-g "${target}:${a.line}"` : `"${target}"`;
    await ag.hand.call("launch", { target: exe, args });
    await ag.waitScreen(before, null, null, { maxMs: 5000, settleMs: 3000, stableMs: 400 });
    return { ok: true, big: true, summary: target ? `Opened ${path.basename(target)} in ${S.EDITOR_NAME[a.app]}.` : `Opened ${S.EDITOR_NAME[a.app]}.` };
  },

  async ask_claude(ag, a, obs) {
    const app = a.where !== "web" && (ag.index.apps || []).find((x) => /^claude$/i.test(x.name));
    let how;
    if (app) {
      const r = await ag.opener.open("Claude");
      if (r.ok === false) return r;
      if (!(await waitFront(ag, /^claude$/i, 6000))) return { ok: false, error: "The Claude app didn't come to the front." };
      await sleep(600);
      how = "the Claude app";
    } else {
      await openWeb(ag, "https://claude.ai/new", "claude", obs);
      how = "claude.ai";
    }
    let o = await ag.observe({ image: false, elements: true });
    const fresh = o.elements.find((e) => /button|link|menuitem/i.test(e.role) && /^new chat$/i.test(e.name || ""));
    if (fresh && app) { await ag.hand.call("click", { x: fresh.cx, y: fresh.cy, ms: 150 }); await sleep(700); o = await ag.observe({ image: false, elements: true }); }
    const box = o.elements.find((e) => /edit|document|text|combo/i.test(e.role) && !e.disabled && /prompt|message|reply|claude|help|ask|chat/i.test(e.name || ""));
    if (!box) return { ok: true, big: true, how, next: `Claude is open (${how}). Start a new chat if an old one is showing, click the message box and type_text the prompt with press_enter. Then done (or read the answer if the user wants it).` };
    const before = await ag.thumb();
    await ag.hand.call("click", { x: box.cx, y: box.cy, ms: 150 });
    await sleep(150);
    await ag.hand.call("paste", { text: a.prompt, enter: true });
    await ag.waitScreen(before, null, null, { maxMs: 2000, settleMs: 1000, stableMs: 200 });
    return { ok: true, big: true, how, asked: true, summary: "Asked Claude.", next: "If the user wants Claude's answer, wait about 5 seconds, then read_page and show_answer a short summary of the reply. Otherwise done." };
  },

  async plan_schedule(ag, a, obs) {
    const req = { ...a };
    let plan;
    for (let round = 0; round < 3; round++) {
      ag.ui.buddy({ state: "thinking" });
      plan = await schedule.generate(ag.provider, req, {
        signal: ag.controller.signal,
        onProgress: (i, n) => ag.ui.status(n > 1 ? `Writing your plan: week ${i} of ${n}` : "Writing your plan", "thinking"),
      });
      ag.check();
      const evts = schedule.events(plan.days);
      if (!evts.length) return { ok: false, error: "The plan came out empty. Ask the user for their free hours and try again." };
      ag.trace("schedule", { days: plan.days.length, events: evts.length, ms: plan.ms, round });
      ag.ui.answer({ title: `${a.goal.slice(0, 60)}: ${evts.length} sessions`, text: schedule.overview(plan.days) });
      ag.task.facts.answer = "schedule";
      const q = `Add these ${evts.length} sessions to your Google Calendar? Or tell me what to change.`;
      ag.ui.buddy({ state: "waiting" });
      ag.ui.status(q, "ask");
      ag.ui.say(`Plan ready: ${evts.length} sessions. Calendar mein add karun? Haan, nahi, ya batao kya badalna hai.`);
      const ans = await ag.askUser(q, ["Yes, add them", "No"]);
      ag.check();
      if (ans == null) return { ok: false, error: "No answer.", final: { ok: false, summary: "No answer, so I didn't add it. The plan is still on screen." } };
      const yes = voiceAnswer(ans);
      if (yes === true) break;
      if (yes === false) return { ok: true, declined: true, final: { ok: true, summary: "Okay, I didn't add it to your calendar." } };
      if (round === 2) return { ok: false, error: "Too many changes.", final: { ok: false, summary: "I've changed it three times; say the full request again with everything you want." } };
      req.notes = [req.notes, ans].filter(Boolean).join(". "); // "make weekends lighter", "start at 6 am"…
    }
    let evts = schedule.events(plan.days);
    const g = calendarApi(ag);
    if (g) {
      let added = 0;
      try {
        for (const e of evts) {
          ag.check();
          ag.ui.status(`Adding to your calendar: ${added + 1} of ${evts.length}`, "thinking");
          await g.addEvent({ title: e.title, date: e.date, start: e.start, end: e.end, details: e.details });
          added++;
        }
        ag.trace("schedule-api", { events: added });
        return { ok: true, added, final: { ok: true, summary: `Added ${added} sessions to your Google Calendar.` } };
      } catch (e) {
        if (ag.controller.signal.aborted) throw e;
        ag.trace("google-calendar-error", { action: "schedule", added, error: String((e && e.message) || e).slice(0, 200) });
        if (added) { const done = new Set(evts.slice(0, added)); evts = evts.filter((x) => !done.has(x)); }
      }
    }
    // One calendar file with every session (or the ones not added yet), in the user's Documents.
    const docs = (files.knownFolders().documents || [])[0] || path.join(os.homedir(), "Documents");
    const dir = path.join(docs, "Jonathan schedules");
    fs.mkdirSync(dir, { recursive: true });
    const name = a.goal.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 50) || "Schedule";
    const file = S.freeName(dir, `${name} ${a.start_date}.ics`);
    fs.writeFileSync(file, schedule.toIcs(evts, { name }));
    ag.trace("schedule-file", { path: files.shortPath(file), events: evts.length });
    const w = await openWeb(ag, "https://calendar.google.com/calendar/u/0/r/settings/export", S.SITE_OF.calendar, obs);
    return {
      ok: true, big: true, saved: file, events: evts.length, how: w.how,
      summary: `Saved ${evts.length} sessions to ${files.shortPath(file)}. On Google Calendar's Import page, choose that file and press Import.`,
      next: `Google Calendar's Import & export page is open. The user already approved adding these ${evts.length} events. ` +
        `Click "Select file from your computer", then in the Open dialog type_text the full path "${file}" with press_enter, ` +
        `check the "Add to calendar" box shows the user's own calendar, then click Import. Then done, saying how many sessions were added. ` +
        `If any step doesn't work, call done and tell the user to pick the file "${files.shortPath(file)}" and press Import themselves.`,
    };
  },

  async standing_rule(ag, a) {
    const st = ag.settings;
    let phrases = [...(st.approvePhrases || [])];
    if (a.action === "add" && !phrases.includes(a.phrase)) phrases = [...phrases, a.phrase].slice(-10);
    if (a.action === "remove") phrases = phrases.filter((p) => p !== a.phrase);
    if (a.action !== "list") ag.store.set({ approvePhrases: phrases });
    const list = phrases.map((p) => `saying “${p}”`);
    const now = list.length ? `Approves a waiting confirmation: ${list.join(", ")}. Never payments, deleting or commands.` : "No standing rules.";
    const head = a.action === "add" ? "Saved. " : a.action === "remove" ? "Removed. " : "";
    return { ok: true, rules: list, summary: head + now };
  },

  async capture(ag, a, obs) {
    const mon = obs.monitor;
    let rect = null;
    if (a.what === "window") rect = obs.window && obs.window.rect;
    else if (a.what === "element") {
      const e = (obs.elements || [])[a.element - 1];
      if (!e) return { ok: false, error: `Element ${a.element} doesn't exist. Use a number from the list, or what = region.` };
      rect = e.rect;
    } else if (a.what === "region") rect = gridRect(a, mon);
    rect = clampRect(rect || mon, mon);
    const file = mediaFile("pictures", path.join("Screenshots", "Jonathan"), "png");
    await ag.hand.call("saveScreenshot", { path: file, rect, clipboard: true });
    ag.lastFile = file;
    ag.task.facts.saved = files.shortPath(file);
    return {
      ok: true, saved: files.shortPath(file), on_clipboard: true,
      summary: `Captured it: saved to ${files.shortPath(file)} and copied, so Ctrl+V pastes it.`,
      tip: "To put it in an email or chat: click in the message body and press ctrl+v (shows inline), or attach_file with name 'last' (as a file).",
    };
  },

  async record(ag, a, obs) {
    if (typeof ag.ui.record !== "function") return { ok: false, error: "Recording needs the Jonathan app (not available here)." };
    const mon = obs.monitor;
    const rect = clampRect(a.what === "window" ? obs.window && obs.window.rect : a.what === "region" ? gridRect(a, mon) : mon, mon);
    const file = mediaFile("videos", "Jonathan", "webm");
    ag.ui.status(`Recording ${a.seconds} s…`, "working");
    const r = await ag.ui.record({ seconds: a.seconds, rect, monitor: mon, file, signal: ag.controller.signal });
    ag.check();
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || "The recording didn't start." };
    ag.lastFile = file;
    ag.task.facts.saved = files.shortPath(file);
    return { ok: true, saved: files.shortPath(file), seconds: a.seconds, summary: `Recorded ${a.seconds} s: saved to ${files.shortPath(file)}.`, tip: "To send it, attach_file with name 'last'." };
  },

  async attach_file(ag, a, obs) {
    let file;
    if (/^(last|it|that|this|the (last )?(screenshot|recording|capture|video)|wo|woh|ye|yeh)$/i.test(a.name)) {
      file = ag.lastFile;
      if (!file || !fs.existsSync(file)) return { ok: false, error: "I haven't made a screenshot or recording yet. Use capture / record first, or ask_user which file." };
    } else {
      const r = await resolvePath(ag, a);
      if (!r.ok) return r;
      file = r.path;
    }
    if (!fs.statSync(file).isFile()) return { ok: false, error: `"${files.shortPath(file)}" is a folder. Attach a file.` };
    if (file !== ag.lastFile && !S.insideUser(file)) return { ok: false, error: "I only attach files from your own folders (Desktop, Documents, Downloads…)." };
    let dlg = isFileDialog(obs.window) ? obs.window : null;
    if (!dlg) {
      const el = (obs.elements || []).find((e) => /^(attach files?|attach a file|add attachment|attach|upload( a)? files?|choose files?|select files?( from your computer)?|browse( files)?)$/i.test(String(e.name || "").trim()));
      if (!el) return { ok: false, error: "There's no Attach / Choose file button on screen. Open the email draft (or the upload page) first, then call attach_file again." };
      await ag.hand.call("click", { x: el.cx, y: el.cy, ms: 150 });
      dlg = await waitDialog(ag, 6000);
      if (!dlg) return { ok: false, error: "I clicked Attach but no file window opened. Look at the screen and try another way." };
    }
    await sleep(350);
    await ag.hand.call("paste", { text: file, enter: true });
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      const w = await ag.hand.call("foreground").then((r) => r.window).catch(() => null);
      if (!w || w.hwnd !== dlg.hwnd) break;
      await sleep(150);
    }
    ag.task.facts.attached = path.basename(file);
    return {
      ok: true, big: true, attached: path.basename(file), summary: `Attached ${path.basename(file)}.`,
      next: "Check on the screenshot that the attachment shows (big files take a few seconds to upload), then carry on with the task.",
    };
  },

  async look_camera(ag, a) {
    if (typeof ag.ui.camera !== "function") return { ok: false, error: "The camera needs the Jonathan app (not available here)." };
    const yes = await ag.confirm({
      kind: "action", title: "Camera", app: "Camera", voiceOk: true, yesLabel: "Turn on",
      summary: `Turn on your camera, take one photo and send it to Google Gemini to answer: “${a.question}”`,
      reason: "The camera turns off right after the photo",
    });
    ag.check();
    if (!yes) return { ok: true, declined: true, final: { ok: true, summary: "Okay, the camera stays off." } };
    const shot = await ag.ui.camera({ seconds: 3, signal: ag.controller.signal });
    ag.check();
    if (!shot || !shot.ok) return shot && shot.cancelled ? { ok: true, final: { ok: true, summary: "Okay, camera off." } } : { ok: false, error: (shot && shot.error) || "No photo was taken." };
    ag.ui.status("Looking at the photo", "thinking");
    ag.ui.buddy({ state: "thinking" });
    const r = await ag.provider.generateText({
      system: "You look at one webcam photo and answer the user's question about it. Be specific and brief: what you see, then the answer. Read any text exactly. If the photo doesn't show it clearly, say what to hold up or move. Reply in the user's language (Hinglish in Roman letters if they used Hinglish). Short lines, '- ' bullets for lists.",
      parts: [{ inlineData: { mimeType: "image/jpeg", data: shot.jpeg } }, { text: a.question }],
      models: writer(ag, true), signal: ag.controller.signal,
    });
    ag.check();
    ag.ui.answer({ title: a.question.slice(0, 60), text: r.text });
    ag.task.facts.answer = "camera";
    return { ok: true, summary: "Here's what I see: it's on screen.", answer: r.text.slice(0, 1500) };
  },

  async edit_text(ag, a, obs) {
    const w = obs.window || {};
    if (/^(jonathan|electron)$/i.test(w.process || "")) return { ok: false, error: "My own window is in front. Switch to the app with the text first." };
    if (/^(windowsterminal|cmd|powershell|pwsh|conhost|openconsole|wsl|bash|putty|mintty|alacritty|wezterm-gui)$/i.test(w.process || ""))
      return { ok: false, error: "I won't paste rewritten text into a terminal: pasted lines can run as commands." };
    if (obs.focus && obs.focus.password) return { ok: false, error: "The focus is in a password field. I won't touch that." };
    const h = ag.hand;
    const original = (await h.call("clipboardText").catch(() => ({ text: "" }))).text; // put back afterwards
    await h.call("setClipboard", { text: "\u200b" }).catch(() => {}); // a marker, so an empty copy is detectable
    if (a.scope === "all") { await h.call("keys", { vks: [0x11, 0x41] }); await sleep(80); }
    await h.call("keys", { vks: [0x11, 0x43] });
    await sleep(200);
    let before = (await h.call("clipboardText")).text;
    if (!before || before === "\u200b" || !before.trim()) {
      await h.call("setClipboard", { text: original || "" }).catch(() => {});
      return { ok: false, error: "Nothing was copied. Click into the text (document, editor or message box) first, then call edit_text again." };
    }
    if (before.length > 30000) return { ok: false, error: `That's ${before.length} characters, too long to rewrite in one go. Select a part, then edit_text with scope selection.` };
    ag.ui.status("Rewriting the text", "thinking");
    ag.ui.buddy({ state: "thinking" });
    const r = await ag.provider.generateText({
      system: "You edit text exactly as instructed. Return ONLY the complete new text: no explanations, no quotes, no code fences, nothing before or after. Keep everything the instruction doesn't ask to change (formatting, line breaks, indentation, names, links). For code, return valid code in the same language.",
      parts: [{ text: `Instruction: ${a.instruction}\n\nText:\n${before}` }],
      models: writer(ag, isCodeEditor(w) || before.length > 1500), signal: ag.controller.signal, temperature: 0.2,
    });
    ag.check();
    const out = stripFences(r.text, before);
    if (!out.trim()) return { ok: false, error: "The writing model returned nothing. Try again." };
    if (a.scope === "all") { await h.call("keys", { vks: [0x11, 0x41] }); await sleep(60); }
    await h.call("paste", { text: out, restore: original || "" });
    ag.trace("edit-text", { model: r.model, before: before.length, after: out.length, ms: r.ms });
    return { ok: true, big: true, model: r.model, summary: `Rewrote it (${before.length} → ${out.length} characters). Ctrl+Z undoes it.`, next: "Check the result on the screenshot. Don't save unless the user asked. Then done." };
  },

  async gmail(ag, a, obs) {
    const url = S.gmailUrl(a, await gmailAccount(ag));
    const w = await openWeb(ag, url, S.SITE_OF.gmail, obs);
    return { ok: true, big: true, how: w.how, summary: a.view === "search" ? `Here are the emails for “${a.query}”.` : `Here's your ${a.view === "unread" ? "unread mail" : a.view}.`, next: "Look at the list (or read_page) and do what the user asked: open an email, summarize, or show_answer. Then done." };
  },
};

// ------------------------------------------------------------------ model routing
/** Heavy jobs (code, long documents, photos) go to the stronger writer model first; the rest to the fast model. */
function writer(ag, heavy) {
  const fast = ag.settings.models || [];
  return heavy ? [...new Set([...(ag.settings.writerModels || []), ...fast])] : fast;
}
function isCodeEditor(w) { return /^(code|cursor|antigravity|devenv|idea64|pycharm64|sublime_text|notepad\+\+)$/i.test((w && w.process) || "") || /visual studio code|cursor|antigravity/i.test((w && w.title) || ""); }

// ------------------------------------------------------------------ capture / attach helpers
/** 0-1000 grid box → physical pixels on the active monitor. */
function gridRect(a, mon) {
  const [mx, my, mw, mh] = mon;
  return [Math.round(mx + (a.x / 1000) * mw), Math.round(my + (a.y / 1000) * mh), Math.round((a.w / 1000) * mw), Math.round((a.h / 1000) * mh)];
}
/** Keep a rect on the monitor (maximized windows hang 8 px over the edges). */
function clampRect(r, mon) {
  const [mx, my, mw, mh] = mon;
  const x0 = Math.max(mx, r[0]), y0 = Math.max(my, r[1]);
  const x1 = Math.min(mx + mw, r[0] + r[2]), y1 = Math.min(my + mh, r[1] + r[3]);
  return x1 - x0 >= 8 && y1 - y0 >= 8 ? [x0, y0, x1 - x0, y1 - y0] : [mx, my, mw, mh];
}
function mediaFile(kind, sub, ext) {
  const base = (files.knownFolders()[kind] || [])[0] || path.join(os.homedir(), kind === "videos" ? "Videos" : "Pictures");
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const dir = path.join(base, sub);
  fs.mkdirSync(dir, { recursive: true });
  return S.freeName(dir, `Jonathan ${S.ymd(d)} ${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.${ext}`);
}
const FILE_DIALOG = /^(open|choose files? to upload|file upload|select (a )?files?|upload|browse|insert (picture|file)|attach( file)?s?)\b/i;
function isFileDialog(w) { return !!w && w.class === "#32770" && FILE_DIALOG.test(String(w.title || "").trim()); }
async function waitDialog(ag, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    ag.check();
    const w = await ag.hand.call("foreground").then((r) => r.window).catch(() => null);
    if (isFileDialog(w)) return w;
    await sleep(150);
  }
  return null;
}
/** Models sometimes wrap the text in ``` fences or quotes; take them off unless the original had them. */
function stripFences(t, before) {
  let s = String(t || "");
  const m = /^\s*```[\w+-]*\n([\s\S]*?)\n```\s*$/.exec(s);
  if (m && !/^\s*```/.test(before)) s = m[1];
  if (before && !/\n$/.test(before)) s = s.replace(/\n+$/, "");
  return s;
}

function hintOf(folder) {
  const k = String(folder || "").toLowerCase().replace(/\s*folder$/, "").trim();
  return files.knownFolders()[k] ? k : null;
}

/** A file or folder by name: full path, a folder's own child, the user's folders, or a project folder. Asks when several match. */
async function resolvePath(ag, a) {
  if (path.isAbsolute(a.name)) return fs.existsSync(a.name) ? { ok: true, path: a.name } : { ok: false, error: `"${a.name}" doesn't exist.` };
  const base = S.folderPath(a.folder);
  if (base) {
    let best = null;
    for (const n of fs.readdirSync(base)) { const s = files.fileScore(a.name, n); if (s >= 0.8 && (!best || s > best.s)) best = { s, p: path.join(base, n) }; }
    if (best) return { ok: true, path: best.p };
  }
  const r = await files.findFile(a.name, hintOf(a.folder));
  if (r.best) return { ok: true, path: r.best.path };
  const dir = S.findFolder(a.name);
  if (dir && !r.candidates.length) return { ok: true, path: dir };
  const list = r.candidates.slice(0, 4).map((c) => c.path);
  if (dir) list.unshift(dir);
  if (!list.length) return { ok: false, error: `No file or folder called "${a.name}" in ${r.searched}. ask_user for the exact name.` };
  if (list.length === 1) return { ok: true, path: list[0] };
  const q = `Which one?`;
  const options = list.map((p) => files.shortPath(p));
  ag.ui.buddy({ state: "waiting" });
  ag.ui.status(q, "ask");
  ag.ui.say(`I found ${options.length}. Which one?`);
  const ans = await ag.askUser(q, options);
  ag.check();
  if (ans == null) return { ok: false, error: "No answer from the user.", final: { ok: false, summary: "No answer, so I stopped." } };
  const i = options.findIndex((o) => o.toLowerCase() === String(ans).toLowerCase());
  const n = parseInt(String(ans).replace(/\D/g, ""), 10);
  const pick = i >= 0 ? i : n >= 1 && n <= options.length ? n - 1 : -1;
  if (pick < 0) return { ok: false, error: `The user answered "${ans}", which matches none of the files. ask_user again or call done.` };
  return { ok: true, path: list[pick] };
}

/** The Google account, if the user signed in, allowed Calendar, and left "Use Google Calendar directly" on. */
function calendarApi(ag) {
  const g = ag.google;
  return g && g.signedIn && g.canCalendar && ag.settings.googleCalendar !== false ? g : null;
}

const WEEK = 7;
function ymdAdd(date, n) { const [y, m, d] = date.split("-").map(Number); return S.ymd(new Date(y, m - 1, d + n)); }

async function calendarByApi(ag, g, a) {
  const today = S.ymd(new Date());
  if (a.action === "create") {
    const guests = guestList(a.guests);
    const when = whenText(previewEvent(a, today));
    if (guests.length) {
      // Adding to your own calendar is what you asked for; emailing invitations to other people is a send.
      ag.ui.buddy({ state: "waiting" });
      const yes = await ag.confirm({
        kind: "send", title: "Send invitations?", summary: `Add “${String(a.title).slice(0, 120)}” (${when}) and email an invitation to ${guests.join(", ")}?`,
        reason: "Google emails each guest.", app: "Google Calendar", voiceOk: true, yesLabel: "Yes, invite", noLabel: "Don't add",
      });
      ag.check();
      if (!yes) return { ok: false, declined: true, error: "The user said no. Don't add the event. Call done.", final: { ok: false, summary: "Okay, I didn't add it." } };
    }
    const ev = await g.addEvent(a, { notify: guests.length > 0 });
    ag.trace("calendar-api", { action: "create", guests: guests.length });
    return {
      ok: true, link: ev && ev.htmlLink,
      final: { ok: true, summary: `Added “${a.title}” to your Google Calendar: ${when}${guests.length ? ", invitations sent" : ""}.` },
    };
  }
  let from, to, q, title;
  if (a.action === "search") {
    from = ymdAdd(today, -30); to = ymdAdd(today, 180); q = a.query; title = `Calendar: “${String(a.query).slice(0, 40)}”`;
  } else {
    from = a.date || today;
    to = a.action === "week" ? ymdAdd(from, WEEK - 1) : from;
    title = a.action === "week" ? "Your week" : from === today ? "Today" : `Your calendar, ${from}`;
  }
  const items = await g.listEvents({ from, to, q });
  ag.trace("calendar-api", { action: a.action, events: items.length });
  if (!items.length) return { ok: true, events: 0, final: { ok: true, summary: a.action === "search" ? `No events match “${a.query}”.` : "Nothing on your calendar then." } };
  const lines = items.slice(0, 40).map((e) => `${whenText(e)}  ${e.summary || "(no title)"}${e.location ? " · " + e.location : ""}`);
  ag.ui.answer({ title, text: lines.join("\n") + (items.length > 40 ? `\n…and ${items.length - 40} more` : "") });
  ag.task.facts.answer = "calendar";
  return { ok: true, events: items.length, final: { ok: true, summary: `${items.length} event${items.length === 1 ? "" : "s"}: they're on screen.` } };
}

// ------------------------------------------------------------------ Google Drive
/** The Google account, if the user allowed Drive and left "Use my Google Drive" on. */
function driveApi(ag) {
  const g = ag.google;
  return g && g.signedIn && g.canDrive && ag.settings.googleDrive !== false ? g : null;
}

/** Only the user's own files go up: never app data, hidden folders, or key and password files. */
function uploadable(p) {
  const base = path.basename(p);
  if (!S.insideUser(p)) return false;
  if (path.resolve(p).split(path.sep).some((part) => part.startsWith(".") && part.length > 1)) return false;
  return !/\.(pem|key|pfx|p12|kdbx|ppk|env)$|^id_(rsa|dsa|ecdsa|ed25519)|^\.env/i.test(base);
}

const DRIVE_HOME = "https://drive.google.com/drive/my-drive";
const driveSearch = (q) => `https://drive.google.com/drive/search?q=${encodeURIComponent(String(q || "").slice(0, 100))}`;
const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** A Drive folder Jonathan can see, by name ("" or "Jonathan" = its own folder). null if it can't see one. */
async function driveFolderNamed(ag, g, name) {
  const n = String(name || "").trim();
  if (!n || /^jonathan$/i.test(n)) return { id: await g.jonathanFolder(), name: "Jonathan" };
  const all = (await g.driveList({ name: n, folders: true })).filter((f) => f.name.toLowerCase() === n.toLowerCase());
  if (!all.length) return null;
  return all[0];
}

/** One of Jonathan's Drive files by name; asks when several match. null = not one of Jonathan's files. */
async function driveFileNamed(ag, g, name) {
  const items = await g.driveList({ name });
  if (!items.length) return null;
  const exact = items.filter((f) => f.name.toLowerCase() === String(name).trim().toLowerCase());
  const list = exact.length ? exact : items;
  if (list.length === 1) return list[0];
  const options = list.slice(0, 5).map((f) => `${f.name} (${new Date(f.modifiedTime).toLocaleDateString("en-GB", { day: "numeric", month: "short" })})`);
  ag.ui.buddy({ state: "waiting" });
  ag.ui.status("Which one?", "ask");
  ag.ui.say(`I found ${options.length} in Drive. Which one?`);
  const ans = await ag.askUser("Which one?", options);
  ag.check();
  if (ans == null) return { stop: true };
  const i = options.findIndex((o) => o.toLowerCase() === String(ans).toLowerCase());
  const k = parseInt(String(ans).replace(/\D/g, ""), 10);
  const pick = i >= 0 ? i : k >= 1 && k <= options.length ? k - 1 : -1;
  return pick >= 0 ? list[pick] : { stop: true };
}

const stopped = { ok: false, error: "No clear answer from the user.", final: { ok: false, summary: "No answer, so I stopped." } };

async function driveByApi(ag, g, a, obs) {
  if (a.action === "upload") {
    const found = await resolvePath(ag, { name: a.name, folder: a.folder });
    if (!found.ok) return found;
    const p = found.path;
    if (!uploadable(p)) return { ok: false, error: "I don't upload files from app data, hidden folders, or key and password files. Tell the user to upload it themselves." };
    if (fs.statSync(p).isDirectory()) return { ok: false, error: "That's a folder: I upload files. Zip it first with files zip, then upload the zip." };
    let dest = await driveFolderNamed(ag, g, a.to), note = "";
    if (!dest) { dest = { id: await g.jonathanFolder(), name: "Jonathan" }; note = ` I can only see Drive folders I made, so it's in the Jonathan folder; move it to “${a.to}” in Drive if you like.`; }
    ag.ui.status(`Uploading ${path.basename(p)} (${mb(fs.statSync(p).size)})`, "thinking");
    const f = await g.driveUpload(p, { parent: dest.id });
    ag.trace("drive-api", { action: "upload", bytes: Number(f.size) || 0 });
    return { ok: true, link: f.webViewLink, final: { ok: true, summary: `Uploaded ${f.name} to your Drive (${dest.name} folder).${note}` } };
  }
  if (a.action === "create_doc") {
    const dest = (await driveFolderNamed(ag, g, a.to)) || { id: await g.jonathanFolder(), name: "Jonathan" };
    const f = await g.driveDoc(a.title, a.text || "", dest.id);
    ag.trace("drive-api", { action: "create_doc" });
    return { ok: true, link: f.webViewLink, final: { ok: true, summary: `Made the Google Doc “${f.name}” in your Drive (${dest.name} folder).` } };
  }
  if (a.action === "find") {
    const items = await g.driveList({ name: a.name });
    if (!items.length) return null; // maybe one of the user's own files: search Drive on screen
    ag.ui.answer({ title: `Drive: ${a.name ? `“${String(a.name).slice(0, 40)}”` : "Jonathan's files"}`, text: items.slice(0, 30).map((f) => `${f.name}  ·  ${new Date(f.modifiedTime).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`).join("\n") });
    ag.task.facts.answer = "drive";
    return { ok: true, found: items.length, final: { ok: true, summary: `${items.length} file${items.length === 1 ? "" : "s"} I put in Drive: they're on screen. For your other files, ask me to search Drive.` } };
  }
  const f = await driveFileNamed(ag, g, a.name);
  if (!f) return null; // not one of Jonathan's files: on screen
  if (f.stop) return stopped;
  if (a.action === "open") {
    const w = await openWeb(ag, f.webViewLink, "google drive", obs);
    return { ok: true, big: true, how: w.how, summary: `Opened ${f.name}.` };
  }
  if (a.action === "rename") {
    const r = await g.driveRename(f.id, a.new_name);
    return { ok: true, final: { ok: true, summary: `Renamed ${f.name} to ${r.name}.` } };
  }
  if (a.action === "move") {
    const dest = await driveFolderNamed(ag, g, a.to);
    if (!dest) return null; // a folder of the user's own: move it on screen
    await g.driveMove(f, dest.id);
    return { ok: true, final: { ok: true, summary: `Moved ${f.name} to ${dest.name}.` } };
  }
  if (a.action === "share") {
    const role = a.role === "edit" ? "writer" : "reader";
    ag.ui.buddy({ state: "waiting" });
    const yes = await ag.confirm({
      kind: "send", title: "Share this file?", summary: `Share “${f.name}” with ${a.email} (${role === "writer" ? "can edit" : "can view"})?`,
      reason: "Google emails them a link.", app: "Google Drive", voiceOk: true, yesLabel: "Yes, share", noLabel: "Don't share",
    });
    ag.check();
    if (!yes) return { ok: false, declined: true, error: "The user said no. Don't share it. Call done.", final: { ok: false, summary: "Okay, I didn't share it." } };
    await g.driveShare(f.id, a.email, role);
    return { ok: true, final: { ok: true, summary: `Shared ${f.name} with ${a.email}.` } };
  }
  if (a.action === "trash") {
    ag.ui.buddy({ state: "waiting" });
    const yes = await ag.confirm({
      kind: "delete", title: "Move to Drive's bin?", summary: `Move “${f.name}” to the bin in Google Drive?`,
      reason: "You can restore it from Drive's bin for 30 days.", app: "Google Drive", voiceOk: false, yesLabel: "Yes, move to bin", noLabel: "Keep it",
    });
    ag.check();
    if (!yes) return { ok: false, declined: true, error: "The user said no. Keep it. Call done.", final: { ok: false, summary: "Okay, I kept it." } };
    await g.driveTrash(f.id);
    return { ok: true, final: { ok: true, summary: `Moved ${f.name} to Drive's bin. You can restore it there for 30 days.` } };
  }
  return null;
}

/** No Drive permission, or a file Jonathan didn't make: open Drive in the browser and say how to finish on screen. */
async function driveOnScreen(ag, a, obs) {
  if (a.action === "upload") {
    const found = await resolvePath(ag, { name: a.name, folder: a.folder });
    if (!found.ok) return found;
    if (!uploadable(found.path)) return { ok: false, error: "I don't upload files from app data, hidden folders, or key and password files. Tell the user to upload it themselves." };
    const w = await openWeb(ag, DRIVE_HOME, "google drive", obs);
    return {
      ok: true, big: true, how: w.how, onScreen: true, summary: "Google Drive is open.",
      next: `Google Drive is open in the browser. ${a.to ? `First double-click the folder “${a.to}” to open it. ` : ""}Click "New", then "File upload". ` +
        `In the Open dialog, type_text the full path "${found.path}" with press_enter. Wait until Drive says the upload is complete, then done.`,
    };
  }
  if (a.action === "create_doc") {
    const w = await openWeb(ag, "https://docs.new", "google docs", obs);
    return {
      ok: true, big: true, how: w.how, onScreen: true, summary: "A new Google Doc is open.",
      next: `A new Google Doc is open. Click the title "Untitled document", type_text "${String(a.title).slice(0, 120)}" with press_enter, then click in the page and type_text the document's text. Then done.`,
    };
  }
  const w = await openWeb(ag, a.name ? driveSearch(a.name) : DRIVE_HOME, "google drive", obs);
  const target = `the file “${a.name}” in the results`;
  const next = {
    find: "Read the search results from the screen and show_answer them (names and dates). If there are none, say so in done.",
    open: `Double-click ${target} to open it, then done.`,
    rename: `Right-click ${target}, choose "Rename", select all, type_text "${a.new_name}" with press_enter. Then done.`,
    move: `Right-click ${target}, choose "Organize" then "Move", pick the folder “${a.to}”, and click "Move". Then done.`,
    share: `Right-click ${target}, choose "Share" then "Share", type_text "${a.email}" and pick it from the list, set the role to ${a.role === "edit" ? "Editor" : "Viewer"}, then click "Send": that click emails them (set effect send). Then done.`,
    trash: `Right-click ${target} and choose "Move to bin" (set effect delete; Drive keeps it in the bin for 30 days). Then done.`,
  }[a.action];
  return { ok: true, big: true, how: w.how, onScreen: true, summary: "Google Drive is open.", next: next + " If you can't find the file, ask_user for its exact name." };
}

/** The start/end Google would get, to say "Mon 21 Dec, 17:00–18:00" in the question before anything is added. */
function previewEvent(a, today) {
  const { eventBody } = require("./google");
  const ev = eventBody(a, { timeZone: "local", today });
  const local = (x) => (x.dateTime ? { dateTime: x.dateTime } : x);
  return { start: local(ev.start), end: local(ev.end) };
}

module.exports = { runSkill, label, isFileDialog, stripFences, clampRect, calendarApi, calendarByApi, driveApi, driveByApi, uploadable };
