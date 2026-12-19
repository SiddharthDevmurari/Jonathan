#!/usr/bin/env node
// Terminal front end, for testing the engine without the app.
//   node src/cli.js "open notepad and type hello"            (practice mode: nothing is clicked)
//   node src/cli.js --live "open calculator"                  (really acts; Ctrl+C stops)
"use strict";
const readline = require("node:readline");
const { Hand } = require("./engine/hand");
const { Gemini } = require("./engine/providers/gemini");
const { Store } = require("./engine/store");
const { AppIndex } = require("./engine/apps");
const { Agent } = require("./engine/agent");
const { voiceAnswer } = require("./engine/safety");
const path = require("node:path");

const argv = process.argv.slice(2);
const live = argv.includes("--live");
const text = argv.filter((a) => !a.startsWith("--")).join(" ");
if (!text) { console.log('Usage: node src/cli.js [--live] [--mode careful|handsfree] "request"'); process.exit(1); }

const store = new Store();
store.settings.dryRun = !live; // not saved
const mi = argv.indexOf("--mode");
if (mi >= 0) store.settings.mode = argv[mi + 1];

// Answers can be typed, or piped in ahead of time (one per line).
const rl = readline.createInterface({ input: process.stdin });
const lines = [], waiting = [];
let ended = false;
rl.on("line", (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
rl.on("close", () => { ended = true; while (waiting.length) waiting.shift()(null); });
const ask = (q) => {
  process.stdout.write(q);
  if (lines.length) { const l = lines.shift(); console.log(l); return Promise.resolve(l); }
  if (ended) { console.log("(no answer)"); return Promise.resolve(null); }
  return new Promise((r) => waiting.push(r));
};

const hand = new Hand();
const index = new AppIndex({ cacheFile: path.join(store.dir, "apps.json") });
const provider = new Gemini({ apiKey: process.env.GEMINI_API_KEY, models: store.settings.models, onFallback: (m) => console.log(`  (switched to ${m})`) });
const t0 = Date.now();
const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + "s";
const agent = new Agent({
  hand, provider, store, index,
  ui: {
    status: (t, tone) => console.log(`${ts()}  [${tone || "info"}] ${t}`),
    step: (s) => s.state !== "now" && console.log(`${ts()}    ${s.state === "done" ? "✓" : s.state === "wait" ? "?" : "✗"} ${s.label}${s.ms ? `  (${s.ms} ms)` : ""}`),
    confirm: async (req) => voiceAnswer((await ask(`${ts()}  ⚠ ${req.summary}\n         ${req.reason}. Allow? [y/N] `)) || "") === true,
    ask: async (q) => await ask(`${ts()}  ? ${q}\n  > `),
    plan: (p) => {
      if (p.steps) console.log(`${ts()}  PLAN\n` + p.steps.map((x, i) => `         ${i + 1}. ${x}`).join("\n"));
      else if (p.current) console.log(`${ts()}    → plan step ${p.current}`);
    },
  },
});
agent.on("model", (m) => console.log(`${ts()}    · model ${m.model} ${m.ms} ms`));
process.on("SIGINT", () => { agent.cancel("Stopped with Ctrl+C."); });

(async () => {
  console.log(`${live ? "LIVE" : "PRACTICE (dry run)"} · mode ${store.settings.mode} · "${text}"`);
  index.ready();
  const r = await agent.run(text);
  console.log(`${ts()}  ${r.ok ? "DONE" : "NOT DONE"}: ${r.summary}`);
  hand.stop();
  rl.close();
})();
