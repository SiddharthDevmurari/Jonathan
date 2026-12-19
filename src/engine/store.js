// Local data: settings, memory and the activity trace. Everything stays in the data folder on this PC.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = {
  mode: "careful", // careful | handsfree | everything
  dryRun: false,
  voiceReplies: true,
  conversation: true, // after a spoken task, listen a few seconds for a follow-up
  language: "auto", // auto | hinglish | english
  models: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-flash-lite-latest"],
  planner: true, // a second model breaks unfamiliar tasks into steps first
  plannerModels: ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
  // Long writing (rewrites, code, study plans, camera questions): a stronger model first, the fast one if it's busy.
  writerModels: ["gemini-3.5-flash", "gemini-3.1-flash-lite"],
  approvePhrases: [], // standing rules: extra words that approve a waiting confirmation ("bhej do")
  plannerLocal: "", // an Ollama model for planning ("" = Gemini). Only used if it passed the planner exam.
  plannerExams: {}, // model → exam result
  maxTurns: 30,
  marks: true,
  maxEdge: 1280,
  hotkeys: { bar: "Alt+J", talk: "Alt+K" },
  keySource: "auto", // auto (env var, else saved) | saved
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
    // Short-term memory: the last few tasks, so "him", "it", "there", "again" make sense. Kept on this PC only.
    this.recentFile = path.join(dir, "recent.json");
    this.recentAll = [];
    try { this.recentAll = JSON.parse(fs.readFileSync(this.recentFile, "utf8")); } catch {}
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
    return this.settings;
  }

  remember(fact) {
    if (!this.memory.includes(fact)) this.memory.push(fact);
    if (this.memory.length > 100) this.memory.shift();
    fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
  }

  forget(i) {
    this.memory.splice(i, 1);
    fs.writeFileSync(this.memFile, JSON.stringify(this.memory, null, 2));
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

module.exports = { Store, DEFAULTS, defaultDir };
