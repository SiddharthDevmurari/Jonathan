// Local data: settings, memory and the activity trace. Everything stays in the data folder on this PC.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { SETTINGS_KEYS: SYNCED, cleanSettings, cleanMemory } = require("./sync");

const DEFAULTS = {
  mode: "careful", // careful | handsfree | everything
  dryRun: false,
  voiceReplies: true,
  conversation: false, // after a spoken task, listen a few seconds for a follow-up (off: the corner button starts listening)
  orb: true, // the corner button: Jonathan's logo at the bottom right, click to talk; the small button opens the bar
  wakeWord: false, // "Hey Jonathan": Windows' offline recognizer listens for the wake phrase (off until turned on)
  language: "auto", // auto | hinglish | english
  models: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-flash-lite-latest"],
  planner: true, // a second model breaks unfamiliar tasks into steps first
  plannerModels: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
  // Long writing (rewrites, code, study plans, camera questions): a stronger model first, the fast one if it's busy.
  writerModels: ["gemini-3.5-flash", "gemini-3.1-flash-lite"],
  approvePhrases: [], // standing rules: extra words that approve a waiting confirmation ("bhej do")
  plannerLocal: "", // an Ollama model for planning ("" = Gemini). Only used if it passed the planner exam.
  plannerExams: {}, // model → exam result
  aiProvider: "gemini", // AI service in use: gemini | anthropic | openai | openrouter (others only after passing the test)
  aiModels: {}, // service → chosen model
  aiModelLists: {}, // service → models its key offers (images + tools)
  aiExams: {}, // "service:model" → test result
  maxTurns: 30,
  marks: true,
  maxEdge: 1280,
  hotkeys: { bar: "Alt+J", talk: "Alt+K" },
  keySource: "auto", // auto (env var, else saved) | saved
  googleCalendar: true, // signed in with Calendar allowed: add and read events through Google's API
  googleDrive: true, // signed in with Drive allowed: upload, make Docs, move, share files Jonathan put in Drive
  googleSync: true, // signed in with Sync allowed: settings, memory and people follow you to your other PCs
};

function defaultDir() {
  const base = process.env.APPDATA || path.join(require("node:os").homedir(), ".config");
  return path.join(base, "Jonathan");
}

const RECENT_MS = 2 * 60 * 60 * 1000;

class Store {
  constructor(dir = defaultDir()) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, "traces"), { recursive: true });
    this.file = path.join(dir, "settings.json");
    this.memFile = path.join(dir, "memory.json");
    this.settings = { ...DEFAULTS };
    try { Object.assign(this.settings, JSON.parse(fs.readFileSync(this.file, "utf8"))); } catch {}
    this.memory = [];
    try { this.memory = JSON.parse(fs.readFileSync(this.memFile, "utf8")); } catch {}
    // People: rules the user set so names are never guessed ("darshil" → this exact email / WhatsApp chat).
    this.peopleFile = path.join(dir, "people.json");
    this.people = [];
    try { this.people = JSON.parse(fs.readFileSync(this.peopleFile, "utf8")).filter((p) => p && p.name); } catch {}
    // Short-term memory: the last few tasks, so "him", "it", "there", "again" make sense. Kept on this PC only.
    this.recentFile = path.join(dir, "recent.json");
    this.recentAll = [];
    try { this.recentAll = JSON.parse(fs.readFileSync(this.recentFile, "utf8")); } catch {}
    // When settings, memory and people last changed, for "Sync across PCs" (sync.js). onChange is set by the app.
    this.stampsFile = path.join(dir, "sync-stamps.json");
    this.stamps = {};
    try { this.stamps = JSON.parse(fs.readFileSync(this.stampsFile, "utf8")) || {}; } catch {}
    this.onChange = null;
  }

  /** When a synced part last changed (before the first change, its file's time). */
  stamp(section) {
    if (this.stamps[section]) return this.stamps[section];
    const file = { settings: this.file, memory: this.memFile, people: this.peopleFile }[section];
    try { return Math.floor(fs.statSync(file).mtimeMs); } catch { return 0; }
  }

  touch(section) {
    this.stamps[section] = Date.now();
    try { fs.writeFileSync(this.stampsFile, JSON.stringify(this.stamps)); } catch {}
    if (this.onChange) try { this.onChange(section); } catch {}
  }

  /** Write a part that came from another PC (already merged), keeping its time so it isn't sent straight back. */
  applySynced(section, data, at) {
    if (section === "settings") {
      Object.assign(this.settings, cleanSettings(data));
      fs.writeFileSync(this.file, JSON.stringify(this.settings, null, 2));
    } else if (section === "memory") {
      this.memory = cleanMemory(data);
      fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
    } else if (section === "people") {
      const seen = new Set();
      this.people = (Array.isArray(data) ? data : []).map(cleanPerson).filter((p) => !p.error && !seen.has(p.id) && seen.add(p.id)).slice(0, 200);
      fs.writeFileSync(this.peopleFile, JSON.stringify(this.people, null, 2));
    } else return;
    this.stamps[section] = at || Date.now();
    try { fs.writeFileSync(this.stampsFile, JSON.stringify(this.stamps)); } catch {}
  }

  /** Tasks from the current conversation: the last 8, none older than 2 hours. */
  get recent() {
    const cutoff = Date.now() - RECENT_MS;
    return this.recentAll.filter((r) => r.at >= cutoff).slice(-8);
  }

  addRecent(entry) {
    this.recentAll = [...this.recent, { at: Date.now(), ...entry }].slice(-8);
    try { fs.writeFileSync(this.recentFile, JSON.stringify(this.recentAll, null, 2)); } catch {}
  }

  clearRecent() {
    this.recentAll = [];
    try { fs.writeFileSync(this.recentFile, "[]"); } catch {}
  }

  set(patch) {
    Object.assign(this.settings, patch);
    fs.writeFileSync(this.file, JSON.stringify(this.settings, null, 2));
    if (Object.keys(patch).some((k) => SYNCED.includes(k))) this.touch("settings");
    return this.settings;
  }

  remember(fact) {
    if (!this.memory.includes(fact)) this.memory.push(fact);
    if (this.memory.length > 100) this.memory.shift();
    fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
    this.touch("memory");
  }

  forget(i) {
    this.memory.splice(i, 1);
    fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
    this.touch("memory");
  }

  /** Change or add one remembered fact (index -1 = add). */
  editMemory(i, text) {
    text = String(text || "").trim().slice(0, 300);
    if (!text) return this.forget(i);
    if (i >= 0 && i < this.memory.length) this.memory[i] = text;
    else if (!this.memory.includes(text)) this.memory.push(text);
    fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
    this.touch("memory");
  }

  /** Add or update a person. Returns the saved person or { error }. */
  savePerson(p) {
    const clean = cleanPerson(p);
    if (clean.error) return clean;
    const clash = this.people.find((x) => x.id !== clean.id && namesOf(x).some((n) => namesOf(clean).includes(n)));
    if (clash) return { error: `"${namesOf(clean).find((n) => namesOf(clash).includes(n))}" already belongs to ${clash.name}.` };
    const i = this.people.findIndex((x) => x.id === clean.id);
    if (i >= 0) this.people[i] = clean; else this.people.push(clean);
    fs.writeFileSync(this.peopleFile, JSON.stringify(this.people, null, 2));
    this.touch("people");
    return clean;
  }

  removePerson(id) {
    this.people = this.people.filter((p) => p.id !== id);
    fs.writeFileSync(this.peopleFile, JSON.stringify(this.people, null, 2));
    this.touch("people");
  }

  /** The person a spoken name means ("darshil", "Darshil bhai", "darsh"), or null. */
  findPerson(said) {
    const n = norm(said).replace(/\b(bhai|bhaiya|sir|ji|madam|didi|ko|ke|se|to)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!n) return null;
    const exact = this.people.find((p) => namesOf(p).includes(n));
    if (exact) return exact;
    const byFirst = this.people.filter((p) => firstName(p) === n && n.length >= 3);
    return byFirst.length === 1 ? byFirst[0] : null; // two Darshils: the first name alone doesn't decide
  }

  /** What the AI is told: people rules first (they win over guessing), then free-form facts. */
  memoryForAI() {
    return [...this.people.map(personLine), ...this.memory];
  }

  trace(taskId) {
    const file = path.join(this.dir, "traces", new Date().toISOString().slice(0, 10) + ".jsonl");
    return (event, data = {}) => {
      try {
        fs.appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), task: taskId, event, ...data }) + "\n");
      } catch {}
    };
  }
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}@.\s]/gu, " ").replace(/\s+/g, " ").trim();
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
/** Every name a person answers to, normalised: their name, first name, and the extra names the user gave. */
function namesOf(p) {
  return [...new Set([p.name, ...(p.calls || [])].map(norm).filter(Boolean))];
}
const firstName = (p) => norm(p.name).split(" ")[0];
function cleanPerson(p) {
  p = p || {};
  const name = String(p.name || "").trim().slice(0, 60);
  if (!name) return { error: "Give the person a name." };
  const email = String(p.email || "").trim().slice(0, 120);
  if (email && !EMAIL.test(email)) return { error: `"${email}" isn't an email address.` };
  const calls = (Array.isArray(p.calls) ? p.calls : String(p.calls || "").split(",")).map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 8);
  const out = {
    id: /^[a-z0-9]{6,20}$/.test(p.id || "") ? p.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name, calls, email,
    whatsapp: String(p.whatsapp || "").trim().slice(0, 60),
    phone: String(p.phone || "").replace(/[^\d+ ]/g, "").trim().slice(0, 20),
    note: String(p.note || "").trim().slice(0, 160),
  };
  if (!out.email && !out.whatsapp && !out.phone && !out.note) return { error: "Add at least an email, a WhatsApp name, a phone number or a note." };
  return out;
}
function personLine(p) {
  const said = [p.name, ...(p.calls || [])].map((n) => `"${n}"`).join(" or ");
  const bits = [`Person: when the user says ${said}, they mean ${p.name}. Use these details exactly and never ask which ${p.name.split(" ")[0]}.`];
  if (p.email) bits.push(`Email contact: "${p.name}" is ${p.name} <${p.email}>.`);
  if (p.whatsapp) bits.push(`On WhatsApp the chat is named "${p.whatsapp}".`);
  if (p.phone) bits.push(`Phone: ${p.phone}.`);
  if (p.note) bits.push(p.note);
  return bits.join(" ");
}

module.exports = { personLine, namesOf, Store, DEFAULTS, defaultDir };
