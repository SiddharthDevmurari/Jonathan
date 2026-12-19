#!/usr/bin/env node
// Speed report from Jonathan's local traces: how long tasks take and where the time goes.
//   npm run speed            all traces
//   npm run speed -- 2026-12-19   only that day (or a prefix: 2026-12)
// Reads %APPDATA%\Jonathan\traces\*.jsonl (or the folder given with --dir). Nothing is sent anywhere.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const args = process.argv.slice(2);
const dirArg = args.indexOf("--dir");
const dir = dirArg >= 0 ? args[dirArg + 1] : path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Jonathan", "traces");
const day = args.find((a, i) => /^\d{4}(-\d{2}){0,2}$/.test(a) && args[i - 1] !== "--dir") || "";

if (!fs.existsSync(dir)) { console.log(`No traces yet in ${dir}. Use Jonathan for a bit, then run this again.`); process.exit(0); }
const tasks = new Map();
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl") && f.startsWith(day)).sort()) {
  for (const line of fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (!tasks.has(e.task)) tasks.set(e.task, { events: [] });
    tasks.get(e.task).events.push(e);
  }
}

const pct = (xs, p) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const sec = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(2) + " s" : "  -   ");
const rows = { task: [], model: [], observe: [], act: [], skill: [], plan: [], turns: [], instant: 0, planSkipped: 0, finished: 0 };
const kinds = new Map();
for (const { events } of tasks.values()) {
  const end = events.find((e) => e.event === "end");
  const start = events.find((e) => e.event === "start");
  if (!end || !start || start.dryRun) continue;
  rows.task.push(end.ms);
  const models = events.filter((e) => e.event === "model");
  rows.turns.push(models.length);
  if (!models.length) rows.instant++;
  for (const m of models) { rows.model.push(m.ms); if (m.obsMs) rows.observe.push(m.obsMs); }
  for (const a of events.filter((e) => e.event === "act" && e.ms)) rows.act.push(a.ms);
  for (const s of events.filter((e) => e.event === "skill" && e.ms)) { rows.skill.push(s.ms); kinds.set(s.name, (kinds.get(s.name) || 0) + 1); }
  for (const p of events.filter((e) => e.event === "plan")) rows.plan.push(p.ms);
  if (events.some((e) => e.event === "plan-skip")) rows.planSkipped++;
}

const n = rows.task.length;
if (!n) { console.log("No finished (non-practice) tasks in the traces yet."); process.exit(0); }
const line = (label, xs, extra = "") => console.log(`${label.padEnd(24)} ${String(xs.length).padStart(5)}   median ${sec(pct(xs, 50))}   p90 ${sec(pct(xs, 90))}${extra}`);
console.log(`Jonathan speed report — ${n} tasks${day ? " on " + day : ""}  (${dir})\n`);
line("Whole task", rows.task, `   target: median ≤ 4 s`);
line("Model turn", rows.model);
line("Look at screen", rows.observe);
line("Click/type/key action", rows.act);
line("Skill", rows.skill);
line("Planner", rows.plan);
const turns = rows.turns;
console.log(`\nModel turns per task: median ${pct(turns, 50)}, p90 ${pct(turns, 90)}.  No model at all (instant): ${rows.instant} of ${n} (${Math.round((rows.instant / n) * 100)}%).  Planner skipped: ${rows.planSkipped}.`);
if (kinds.size) console.log("Skills used: " + [...kinds].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(", "));
