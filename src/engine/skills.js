// Skills: one tool call does a whole known job in a supported app, the fast and reliable way
// (deep links, Windows APIs, the file system), instead of many clicks guessed from screenshots.
// Each skill returns { ok, summary?, next?, answer?, big? } — "next" tells the model what is left to do on screen.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const files = require("./files");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const planStep = { type: "integer", description: "Which plan step this belongs to (1-based), if there is a plan." };
const str = (description, extra = {}) => ({ type: "string", description, ...extra });

const SETTINGS_PAGES = {
  wifi: "network-wifi", bluetooth: "bluetooth", display: "display", sound: "sound", night_light: "nightlight",
  do_not_disturb: "notifications", notifications: "notifications", power: "powersleep", battery_saver: "batterysaver",
  storage: "storagesense", update: "windowsupdate", apps: "appsfeatures", about: "about", personalization: "personalization",
  mouse: "mousetouchpad", keyboard: "typing", language: "regionlanguage", time: "dateandtime", vpn: "network-vpn",
  hotspot: "network-mobilehotspot", privacy: "privacy", default_apps: "defaultapps", printers: "printers",
};
const SYSTEM_SETTINGS = ["volume", "mute", "unmute", "brightness", "dark_mode", "light_mode", "battery", "screenshot", ...Object.keys(SETTINGS_PAGES)];

const TOOLS = [
  {
    name: "maps",
    description:
      "Google Maps in the browser, in one step: find a place or things nearby ('cafes near me', 'Gateway of India', 'petrol pump near Andheri') or get directions. " +
      "Opens the result directly (never type into Maps yourself). Then read the answer from the screen or read_page.",
    parameters: {
      type: "object",
      properties: {
        action: str("search a place, or directions between two places", { enum: ["search", "directions"] }),
        query: str("What to find (search)."),
        origin: str("Start (directions). Leave empty for the user's current location."),
        destination: str("Where to go (directions)."),
        mode: str("Travel mode (directions).", { enum: ["driving", "walking", "transit", "bicycling", "two-wheeler"] }),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
  {
    name: "calendar",
    description:
      "Google Calendar: open a day or week, search events, or open a NEW EVENT form already filled in (title, date, time, place, details, guests). " +
      "Dates are YYYY-MM-DD and times HH:MM 24-hour, worked out from 'Now' in the context (tomorrow, next Monday…). After create, check the form and click Save.",
    parameters: {
      type: "object",
      properties: {
        action: str("", { enum: ["day", "week", "search", "create"] }),
        date: str("YYYY-MM-DD (day, week, create). Default today."),
        start: str("HH:MM 24h start time (create). Empty = all-day."),
        end: str("HH:MM 24h end time (create). Default start + 1 hour."),
        title: str("Event title (create)."),
        details: str("Description (create)."),
        location: str("Place or 'Google Meet' (create)."),
        guests: str("Comma-separated guest emails (create). Only addresses the user gave or memory has."),
        query: str("Search words (search)."),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
  {
    name: "media",
    description:
      "Music and video. play with a query: opens the search, then click the first real result to play it. Leave app empty unless the " +
      "user named one: then it uses the Spotify app if installed, else YouTube. " +
      "pause, resume, next, previous: controls whatever is playing (media keys), no clicking.",
    parameters: {
      type: "object",
      properties: {
        action: str("", { enum: ["play", "pause", "resume", "next", "previous"] }),
        app: str("Only if the user named it (play).", { enum: ["youtube", "ytmusic", "spotify"] }),
        query: str("Song, artist, video or playlist to find (play)."),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
  {
    name: "system",
    description:
      "Windows in one step: volume (value 0-100, or no value to read it), mute, unmute, brightness (0-100), dark_mode, light_mode, battery (reads it), " +
      "screenshot (saved to Pictures\\Screenshots), or open a Settings page (wifi, bluetooth, display, sound, night_light, do_not_disturb, notifications, power, " +
      "battery_saver, storage, update, apps, about, personalization, mouse, keyboard, language, time, vpn, hotspot, privacy, default_apps, printers). " +
      "To switch Wi-Fi/Bluetooth on or off, open its page with state, then click the toggle.",
    parameters: {
      type: "object",
      properties: {
        setting: str("", { enum: SYSTEM_SETTINGS }),
        value: { type: "number", description: "0-100 for volume or brightness." },
        state: str("Wanted state for a toggle page.", { enum: ["on", "off"] }),
        plan_step: planStep,
      },
      required: ["setting"],
    },
  },
  {
    name: "files",
    description:
      "Files and folders without clicking: find (list matches), show (open the folder in File Explorer with the file selected), new_folder, rename, copy, move, zip, " +
      "delete (to the Recycle Bin, the user is asked first). name = a file or folder name to search for (fuzzy) or a full path. folder = where it is or where to create. " +
      "to = destination folder for copy/move (desktop, downloads, documents, pictures, videos, music, or a full path).",
    parameters: {
      type: "object",
      properties: {
        action: str("", { enum: ["find", "show", "new_folder", "rename", "copy", "move", "zip", "delete"] }),
        name: str("File or folder name, or full path."),
        folder: str("desktop, downloads, documents, pictures, videos, music, onedrive, or a full path."),
        new_name: str("New name (rename)."),
        to: str("Destination folder (copy, move)."),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
  {
    name: "drive",
    description:
      "Google Drive. upload = put a file from this PC into Drive (name = the PC file's name or full path, folder = where it is on the PC; to = Drive folder, default 'Jonathan'). " +
      "create_doc = a new Google Doc (title + text). find = list Drive files matching name. open, rename (new_name), move (to = Drive folder), " +
      "share (email + role view|edit; the user is asked first), trash (to Drive's bin; the user is asked first). " +
      "Files Jonathan put in Drive are done directly; for the user's other Drive files it opens Drive in the browser and you finish on screen.",
    parameters: {
      type: "object",
      properties: {
        action: str("", { enum: ["upload", "create_doc", "find", "open", "rename", "move", "share", "trash"] }),
        name: str("File name (in Drive, or on this PC for upload), or a full PC path for upload."),
        folder: str("upload only: where the file is on this PC (desktop, downloads, documents…)."),
        to: str("Drive folder name (upload, move). Default: Jonathan."),
        new_name: str("New name (rename)."),
        email: str("Who to share with (share). Only addresses the user gave or memory has."),
        role: str("share: view or edit.", { enum: ["view", "edit"] }),
        title: str("create_doc: the document's title."),
        text: str("create_doc: the document's text."),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
  {
    name: "write_note",
    description: "Write text into a NEW note in one step: notepad (new tab), sticky (Sticky Notes, new note) or onenote (new page). The whole text is pasted at once; the user's existing notes are not touched.",
    parameters: {
      type: "object",
      properties: { app: str("", { enum: ["notepad", "sticky", "onenote"] }), text: str("The full text to write."), plan_step: planStep },
      required: ["app", "text"],
    },
  },
  {
    name: "code_editor",
    description:
      "Open an IDE, or a project folder or file in it: vscode, cursor or antigravity (Antigravity IDE). name = folder or file name on this PC (searched in Desktop, Documents, Downloads, home) or a full path. line = go to that line.",
    parameters: {
      type: "object",
      properties: { app: str("", { enum: ["vscode", "cursor", "antigravity"] }), name: str("Folder or file to open."), line: { type: "integer" }, plan_step: planStep },
      required: ["app"],
    },
  },
  {
    name: "ask_claude",
    description: "Ask Claude a question: opens the Claude app (or claude.ai if the app is missing, or where='web'), pastes the prompt into a new chat and sends it. To report the answer, wait, then read_page and show_answer.",
    parameters: {
      type: "object",
      properties: { prompt: str("Exactly what to ask Claude."), where: str("", { enum: ["app", "web"] }), plan_step: planStep },
      required: ["prompt"],
    },
  },
  {
    name: "gmail",
    description:
      "Gmail views in the account already open: inbox, unread, starred, sent, drafts, or search (Gmail syntax works: from:, subject:, has:attachment, after:2026/12/01). " +
      "To reply, forward, archive, star or delete, open the email and click its buttons; send with send_email.",
    parameters: {
      type: "object",
      properties: { view: str("", { enum: ["inbox", "unread", "starred", "sent", "drafts", "search"] }), query: str("Search words (search)."), plan_step: planStep },
      required: ["view"],
    },
  },
  {
    name: "plan_schedule",
    description:
      "Make a schedule over days or weeks (study plan, timetable, routine, 'January daily schedule to become an AI engineer') and put it in Google Calendar in ONE step: " +
      "it writes the plan day by day, shows it to the user, asks before adding, saves one calendar file and opens Google Calendar's Import page. " +
      "Never create many calendar events one by one. Work out the dates from 'Now' (e.g. January = the coming January).",
    parameters: {
      type: "object",
      properties: {
        goal: str("What the schedule is for, in the user's words."),
        start_date: str("YYYY-MM-DD first day."),
        end_date: str("YYYY-MM-DD last day (at most 62 days after the start)."),
        day_start: str("HH:MM 24h: earliest time for blocks. Default 07:00."),
        day_end: str("HH:MM 24h: latest time for blocks. Default 22:00."),
        hours_per_day: { type: "number", description: "Hours of work per day. Default 3." },
        weekends: str("Weekends: same, light (about half) or off. Default light.", { enum: ["same", "light", "off"] }),
        notes: str("Anything else the user asked for (topics, level, breaks, college hours…)."),
        plan_step: planStep,
      },
      required: ["goal", "start_date", "end_date"],
    },
  },
  {
    name: "capture",
    description:
      "Take a picture of part of the screen: the active window, one element (by its number: a chart, an image, a message), a region (0-1000 x,y,w,h) or the whole screen. " +
      "Saves a PNG in Pictures\\Screenshots\\Jonathan AND puts the picture on the clipboard, so ctrl+v pastes it (e.g. into a Gmail body or a WhatsApp chat). " +
      "To send it as a file instead, attach_file with name 'last'.",
    parameters: {
      type: "object",
      properties: {
        what: str("What to capture.", { enum: ["window", "element", "region", "screen"] }),
        element: { type: "integer", description: "Element number (what = element)." },
        x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" },
        plan_step: planStep,
      },
      required: ["what"],
    },
  },
  {
    name: "record",
    description:
      "Record a short screen video (1-30 seconds) of the active window, a region (0-1000 x,y,w,h) or the whole screen. Saves a .webm in Videos\\Jonathan. " +
      "A red REC sign shows while recording. To send it, attach_file with name 'last'.",
    parameters: {
      type: "object",
      properties: {
        seconds: { type: "integer", description: "1-30" },
        what: str("What to record.", { enum: ["window", "region", "screen"] }),
        x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" },
        plan_step: planStep,
      },
      required: ["seconds"],
    },
  },
  {
    name: "attach_file",
    description:
      "Attach a file in the app in front: in a Gmail draft it clicks 'Attach files', in any 'Open' / 'Choose file' dialog it enters the file. " +
      "name 'last' = the screenshot or recording Jonathan just made. Otherwise give the file name (searched in the user's folders) or a full path.",
    parameters: {
      type: "object",
      properties: { name: str("'last', a file name, or a full path."), folder: str("Folder hint (Downloads, Desktop…)."), plan_step: planStep },
      required: ["name"],
    },
  },
  {
    name: "look_camera",
    description:
      "Look through the webcam and answer a question about what's in front of it ('what does this label say?', 'which brownie recipe is this?'). " +
      "Asks the user first, shows a preview with 'Camera on', takes one photo, then turns the camera off. The answer is shown on screen.",
    parameters: { type: "object", properties: { question: str("What to find out from the camera picture."), plan_step: planStep }, required: ["question"] },
  },
  {
    name: "edit_text",
    description:
      "Rewrite the text in the app in front in one go (a document, code file, email body, note): it copies the text out (all, or the current selection), " +
      "a writing model applies the instruction ('fix the grammar', 'make it formal', 'add error handling', 'translate to Hindi'), and pastes the new version back. " +
      "Much faster and more exact than typing. Click into the text first if the focus isn't there. ctrl+z undoes it.",
    parameters: {
      type: "object",
      properties: {
        instruction: str("What to change."),
        scope: str("all = the whole text in the focused field/editor; selection = only what is selected.", { enum: ["all", "selection"] }),
        plan_step: planStep,
      },
      required: ["instruction"],
    },
  },
  {
    name: "standing_rule",
    description:
      "Save, remove or list a standing rule like 'from now on when I say bhej do, send it'. " +
      "A rule only APPROVES the confirmation card that is already waiting (send message, next step); it never starts anything by itself, and never approves payments, deleting or commands.",
    parameters: {
      type: "object",
      properties: {
        action: str("add, remove or list", { enum: ["add", "remove", "list"] }),
        phrase: str("The words (trigger = phrase), e.g. 'bhej do', 'chalo'."),
        plan_step: planStep,
      },
      required: ["action"],
    },
  },
];
const NAMES = new Set(TOOLS.map((t) => t.name));

// ------------------------------------------------------------------ validation
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);

function validate(name, raw) {
  const a = { ...(raw || {}) };
  const tool = TOOLS.find((t) => t.name === name);
  for (const [k, spec] of Object.entries(tool.parameters.properties)) {
    if (a[k] === undefined || a[k] === null || a[k] === "") { delete a[k]; continue; }
    if (spec.enum && !spec.enum.includes(a[k])) return { ok: false, error: `${name}: "${k}" must be one of ${spec.enum.join(", ")}.` };
  }
  for (const k of tool.parameters.required) if (a[k] === undefined) return { ok: false, error: `${name} needs "${k}".` };
  for (const k of ["query", "origin", "destination", "title", "location", "name", "new_name", "to", "folder"]) if (a[k] !== undefined) a[k] = clip(a[k], 300);
  for (const k of ["details", "text", "prompt"]) if (a[k] !== undefined) a[k] = String(a[k]).slice(0, 8000);
  switch (name) {
    case "maps":
      if (a.action === "search" && !a.query) return { ok: false, error: "maps search needs a query." };
      if (a.action === "directions" && !a.destination) return { ok: false, error: "maps directions needs a destination." };
      break;
    case "calendar":
      if (a.date && !DATE.test(a.date)) return { ok: false, error: "calendar date must be YYYY-MM-DD." };
      for (const k of ["start", "end"]) if (a[k] && !TIME.test(a[k])) return { ok: false, error: `calendar ${k} must be HH:MM (24-hour).` };
      if (a.action === "create" && !a.title) return { ok: false, error: "calendar create needs a title." };
      if (a.action === "search" && !a.query) return { ok: false, error: "calendar search needs a query." };
      if (a.guests) {
        const list = String(a.guests).split(/[,;\s]+/).filter(Boolean);
        const bad = list.find((g) => !/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(g));
        if (bad) return { ok: false, error: `"${bad}" is not an email address. Ask the user for the guest's email.` };
        a.guests = list.join(",");
      }
      break;
    case "media":
      if (a.action === "play" && !a.query) a.action = "resume";
      break;
    case "system":
      if (["volume", "brightness"].includes(a.setting) && a.value !== undefined) {
        const v = Number(a.value);
        if (!Number.isFinite(v)) return { ok: false, error: "value must be a number 0-100." };
        a.value = Math.max(0, Math.min(100, Math.round(v)));
      }
      break;
    case "files":
      if (a.action !== "new_folder" && a.action !== "find" && !a.name) return { ok: false, error: `files ${a.action} needs a name.` };
      if (a.action === "find" && !a.name) return { ok: false, error: "files find needs a name." };
      if (a.action === "new_folder" && !a.name) return { ok: false, error: "new_folder needs the folder's name." };
      if (a.action === "rename" && !a.new_name) return { ok: false, error: "rename needs new_name." };
      if ((a.action === "copy" || a.action === "move") && !a.to) return { ok: false, error: `${a.action} needs "to" (the destination folder).` };
      if (a.new_name && /[\\/:*?"<>|]/.test(a.new_name)) return { ok: false, error: 'A name cannot contain \\ / : * ? " < > |' };
      break;
    case "drive":
      if (a.action === "create_doc" && !String(a.title || "").trim()) return { ok: false, error: "create_doc needs a title." };
      if (!["create_doc", "find"].includes(a.action) && !String(a.name || "").trim()) return { ok: false, error: `drive ${a.action} needs the file's name.` };
      if (a.action === "rename" && !String(a.new_name || "").trim()) return { ok: false, error: "rename needs new_name." };
      if (a.action === "move" && !String(a.to || "").trim()) return { ok: false, error: 'move needs "to" (the Drive folder).' };
      if (a.action === "share" && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(a.email || "").trim())) return { ok: false, error: "share needs the person's email address. ask_user for it if memory doesn't have it." };
      if (a.new_name && /[\\/]/.test(a.new_name)) return { ok: false, error: "A Drive name can't contain / or \\." };
      break;
    case "write_note":
      if (!String(a.text).trim()) return { ok: false, error: "write_note needs the text." };
      break;
    case "ask_claude":
      if (!String(a.prompt).trim()) return { ok: false, error: "ask_claude needs the prompt." };
      break;
    case "gmail":
      if (a.view === "search" && !a.query) return { ok: false, error: "gmail search needs a query." };
      break;
    case "capture": {
      if (a.what === "element" && !(Number(a.element) >= 1)) return { ok: false, error: "capture element needs the element number." };
      if (a.what === "region") { const e = box(a); if (e) return { ok: false, error: "capture region: " + e }; }
      break;
    }
    case "record": {
      const n = Math.round(Number(a.seconds));
      if (!(n >= 1)) return { ok: false, error: "record needs seconds (1-30)." };
      a.seconds = Math.min(30, n);
      a.what = a.what || "window";
      if (a.what === "region") { const e = box(a); if (e) return { ok: false, error: "record region: " + e }; }
      break;
    }
    case "standing_rule":
      if (a.action !== "list") {
        a.phrase = clip(a.phrase || "", 40).toLowerCase().replace(/[.!?,"“”]/g, "").replace(/\s+/g, " ").trim();
        if (!a.phrase) return { ok: false, error: "standing_rule needs the phrase." };
        if (/^(no|nahi|nahin|stop|cancel|mat)\b/.test(a.phrase)) return { ok: false, error: "That phrase means no; pick a yes-phrase." };
      }
      break;
    case "attach_file":
      a.name = clip(a.name, 400).replace(/^["']|["']$/g, "");
      if (a.folder !== undefined) a.folder = clip(a.folder, 200);
      break;
    case "look_camera":
      a.question = clip(a.question, 400);
      break;
    case "edit_text":
      a.instruction = String(a.instruction).slice(0, 2000);
      a.scope = a.scope || "all";
      break;
    case "plan_schedule": {
      a.goal = clip(a.goal, 300);
      for (const k of ["start_date", "end_date"]) if (!DATE.test(a[k])) return { ok: false, error: `plan_schedule ${k} must be YYYY-MM-DD.` };
      const days = Math.round((Date.parse(a.end_date) - Date.parse(a.start_date)) / 86400000) + 1;
      if (!(days >= 1)) return { ok: false, error: "plan_schedule end_date must be on or after start_date." };
      if (days > 62) return { ok: false, error: "plan_schedule covers at most 62 days. Plan the first part now." };
      // Models often pick last year's January. A plan is for the future: move it to the coming year.
      const today = ymd(new Date());
      for (let i = 0; i < 2 && a.end_date < today; i++) { a.start_date = addYear(a.start_date); a.end_date = addYear(a.end_date); }
      a.day_start = a.day_start || "07:00";
      a.day_end = a.day_end || "22:00";
      for (const k of ["day_start", "day_end"]) if (!TIME.test(a[k])) return { ok: false, error: `plan_schedule ${k} must be HH:MM (24-hour).` };
      if (a.day_start.padStart(5, "0") >= a.day_end.padStart(5, "0")) return { ok: false, error: "day_end must be later than day_start." };
      const h = Number(a.hours_per_day === undefined ? 3 : a.hours_per_day);
      a.hours_per_day = Number.isFinite(h) ? Math.max(0.5, Math.min(14, h)) : 3;
      a.weekends = a.weekends || "light";
      if (a.notes !== undefined) a.notes = clip(a.notes, 500);
      break;
    }
  }
  if (a.plan_step !== undefined) { const n = Math.round(Number(a.plan_step)); if (n >= 1 && n <= 20) a.plan_step = n; else delete a.plan_step; }
  return { ok: true, args: a };
}

// ------------------------------------------------------------------ links (pure, tested)
const enc = encodeURIComponent;
const pad = (n) => String(n).padStart(2, "0");
/** A region in 0-1000 screenshot coordinates. */
function box(a) {
  for (const k of ["x", "y", "w", "h"]) if (typeof a[k] !== "number" || !Number.isFinite(a[k])) return "give x, y, w and h (0-1000).";
  if (a.x < 0 || a.y < 0 || a.w <= 0 || a.h <= 0 || a.x + a.w > 1001 || a.y + a.h > 1001) return "x, y, w, h must stay inside 0-1000.";
  return null;
}
function addYear(s) { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y + 1, m - 1, Math.min(d, m === 2 && d === 29 ? 28 : d))); }
function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

function mapsUrl(a) {
  if (a.action === "directions") {
    const mode = a.mode === "two-wheeler" ? "two-wheeler" : a.mode || "";
    const q = [`api=1`, a.origin ? `origin=${enc(a.origin)}` : "", `destination=${enc(a.destination)}`, mode ? `travelmode=${enc(mode)}` : ""].filter(Boolean);
    return "https://www.google.com/maps/dir/?" + q.join("&");
  }
  return `https://www.google.com/maps/search/?api=1&query=${enc(a.query)}`;
}

function calendarUrl(a, now = new Date()) {
  const base = "https://calendar.google.com/calendar";
  const date = a.date || ymd(now);
  const [y, m, d] = date.split("-");
  if (a.action === "day") return `${base}/r/day/${+y}/${+m}/${+d}`;
  if (a.action === "week") return `${base}/r/week/${+y}/${+m}/${+d}`;
  if (a.action === "search") return `${base}/r/search?q=${enc(a.query)}`;
  // create
  let dates;
  const compact = date.replace(/-/g, "");
  if (!a.start) {
    const next = new Date(+y, +m - 1, +d + 1);
    dates = `${compact}/${ymd(next).replace(/-/g, "")}`;
  } else {
    const [sh, sm] = a.start.split(":").map(Number);
    let endDate = new Date(+y, +m - 1, +d, sh, sm);
    if (a.end) {
      const [eh, em] = a.end.split(":").map(Number);
      endDate = new Date(+y, +m - 1, +d, eh, em);
      if (endDate <= new Date(+y, +m - 1, +d, sh, sm)) endDate.setDate(endDate.getDate() + 1); // ends after midnight
    } else endDate.setHours(endDate.getHours() + 1);
    const t = (dt) => `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
    dates = `${t(new Date(+y, +m - 1, +d, sh, sm))}/${t(endDate)}`;
  }
  const q = [`action=TEMPLATE`, `text=${enc(a.title)}`, `dates=${dates}`];
  if (a.details) q.push(`details=${enc(a.details)}`);
  if (a.location) q.push(`location=${enc(a.location)}`);
  if (a.guests) q.push(`add=${enc(a.guests)}`);
  try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) q.push(`ctz=${enc(tz)}`); } catch { /* no time zone */ }
  return `${base}/render?${q.join("&")}`;
}

function mediaUrl(a, { spotifyApp = false } = {}) {
  const q = a.query || "";
  if (a.app === "ytmusic") return `https://music.youtube.com/search?q=${enc(q)}`;
  if (a.app === "spotify") return spotifyApp ? `spotify:search:${enc(q)}` : `https://open.spotify.com/search/${enc(q)}`;
  return `https://www.youtube.com/results?search_query=${enc(q)}`;
}

function gmailUrl(a, account = "") {
  const hash = { inbox: "inbox", unread: "search/is%3Aunread", starred: "starred", sent: "sent", drafts: "drafts" }[a.view] || `search/${enc(a.query || "")}`;
  return `https://mail.google.com/mail/u/${account ? enc(account) : "0"}/#${hash}`;
}

const SITE_OF = { maps: "google maps", calendar: "google calendar", gmail: "gmail" };

// ------------------------------------------------------------------ editors
function editorExe(app) {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const pf = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean);
  const c = {
    vscode: [path.join(local, "Programs", "Microsoft VS Code", "Code.exe"), ...pf.map((p) => path.join(p, "Microsoft VS Code", "Code.exe"))],
    cursor: [path.join(local, "Programs", "cursor", "Cursor.exe"), ...pf.map((p) => path.join(p, "Cursor", "Cursor.exe"))],
    antigravity: [path.join(local, "Programs", "Antigravity IDE", "Antigravity IDE.exe"), path.join(local, "Programs", "antigravity", "Antigravity.exe")],
  }[app] || [];
  return c.find((p) => fs.existsSync(p)) || null;
}
const EDITOR_NAME = { vscode: "VS Code", cursor: "Cursor", antigravity: "Antigravity IDE" };

/** Find a project folder by (fuzzy) name in the usual places. */
function findFolder(name) {
  const want = String(name).toLowerCase().replace(/\b(folder|project|directory|repo)\b/g, "").replace(/[^a-z0-9]+/g, "");
  if (!want) return null;
  const home = os.homedir();
  const roots = [path.join(home, "Desktop"), path.join(home, "Documents"), path.join(home, "Downloads"), home, path.join(home, "source", "repos"), path.join(home, "Projects")];
  let best = null;
  for (const r of roots) {
    let list = [];
    try { list = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    for (const d of list) {
      if (!d.isDirectory() || d.name.startsWith(".")) continue;
      const n = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
      const s = n === want ? 1 : n.startsWith(want) || want.startsWith(n) ? 0.85 : n.includes(want) ? 0.75 : 0;
      if (s && (!best || s > best.s)) best = { s, p: path.join(r, d.name) };
    }
    if (best && best.s === 1) break;
  }
  return best && best.s >= 0.75 ? best.p : null;
}

// ------------------------------------------------------------------ files
const home = () => os.homedir();
function folderPath(f) {
  if (!f) return null;
  const k = String(f).toLowerCase().replace(/\s*folder$/, "").trim();
  const known = files.knownFolders()[k];
  if (known && known.length) return known[0];
  if (path.isAbsolute(f) && fs.existsSync(f) && fs.statSync(f).isDirectory()) return f;
  return null;
}
function insideUser(p) {
  const roots = [home(), process.env.OneDrive].filter(Boolean).map((r) => path.resolve(r).toLowerCase() + path.sep);
  const rp = path.resolve(p).toLowerCase() + path.sep;
  // Inside a user folder, but never in its hidden app data (settings and programs live there).
  return roots.some((r) => rp.startsWith(r) && !/^appdata\\/i.test(rp.slice(r.length)));
}
function isRootFolder(p) {
  const rp = path.resolve(p).toLowerCase();
  const all = Object.values(files.knownFolders()).flat().map((x) => path.resolve(x).toLowerCase());
  return rp === path.resolve(home()).toLowerCase() || all.includes(rp);
}
function freeName(dir, name) {
  let p = path.join(dir, name);
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(name), base = ext ? name.slice(0, -ext.length) : name;
  for (let i = 2; i < 100; i++) { p = path.join(dir, `${base} (${i})${ext}`); if (!fs.existsSync(p)) return p; }
  throw new Error("Too many files with that name.");
}
function run(cmd, args, timeout = 15000) {
  return new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, timeout }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim().split(/\r?\n/)[0])) : resolve(String(out)))));
}

module.exports = { TOOLS, NAMES, validate, mapsUrl, calendarUrl, mediaUrl, gmailUrl, SITE_OF, SETTINGS_PAGES, editorExe, EDITOR_NAME, findFolder, folderPath, insideUser, isRootFolder, freeName, run, ymd, sleep };
