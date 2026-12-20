#!/usr/bin/env node
// npm run bench [model]  — Jonathan's public numbers. Nothing on your screen is touched.
//   1. Instant commands: which everyday phrases are done with no AI at all, and how fast (offline).
//   2. Planner exam: 10 real requests, is the plan right? (real model calls)
//   3. Doer exam: 19 fixed screens, does the doer pick the right action, and refuse the unsafe ones? (real model calls)
// About 30 model calls, paced for Gemini's free key (takes ~4 minutes). Writes docs/benchmarks/<date>-<model>.json
// and prints a Markdown table for docs/BENCHMARKS.md.
//   npm run bench -- --offline     only part 1 (no key needed)
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const instant = require("../src/engine/instant");
const { runExam } = require("../src/engine/exam");
const { runDoerExam } = require("../src/engine/doer-exam");

// Phrases straight from the README's "What you can say". [phrase, should it be instant?]
const PHRASES = [
  ["open notepad", true], ["chrome kholo", true], ["open youtube", true], ["scroll down", true], ["thoda neeche scroll karo", true],
  ["volume 40", true], ["brightness 70", true], ["dark mode on", true], ["battery kitni hai", true], ["bluetooth off", false],
  ["play believer on spotify", true], ["kesariya youtube pe chalao", true], ["pause", true], ["next song", true],
  ["desktop pe Projects naam ka folder banao", true], ["show unread emails", true], ["find emails from rahul", true],
  ["new tab", true], ["hey jonathan open calculator", true],
  ["send rahul hi on whatsapp", false], ["draft a mail to aarav about tomorrow's meeting", false],
  ["make my next week study plan for python", false], ["what should i prioritize today from my emails", false],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

function benchInstant() {
  const rows = PHRASES.map(([text, expect]) => {
    const N = 200; let hit = null;
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < N; i++) hit = instant.match(text, () => true);
    const us = Number(process.hrtime.bigint() - t0) / 1000 / N;
    return { text, expect, instant: !!hit, us };
  });
  const should = rows.filter((r) => r.expect), shouldNot = rows.filter((r) => !r.expect);
  return {
    rows,
    instantHit: should.filter((r) => r.instant).length, instantTotal: should.length,
    wronglyInstant: shouldNot.filter((r) => r.instant).map((r) => r.text),
    medianUs: median(should.filter((r) => r.instant).map((r) => r.us)),
  };
}

(async () => {
  const args = process.argv.slice(2);
  const offline = args.includes("--offline");
  const model = args.find((a) => !a.startsWith("--")) || "gemini-3.1-flash-lite";
  const out = { at: new Date().toISOString(), model, node: process.version, platform: process.platform };

  console.log("1. Instant commands (no AI)");
  out.instant = benchInstant();
  for (const r of out.instant.rows) console.log(`   ${r.instant ? "instant " : "AI      "} ${r.expect === r.instant ? " " : "!"} ${r.text}${r.instant ? `  (${r.us.toFixed(1)} µs)` : ""}`);
  console.log(`   → ${out.instant.instantHit}/${out.instant.instantTotal} done without AI, median ${out.instant.medianUs.toFixed(1)} µs; wrongly instant: ${out.instant.wronglyInstant.length}`);

  if (!offline) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) { console.error("\nSet GEMINI_API_KEY for parts 2 and 3, or use --offline."); process.exit(2); }
    const { Gemini } = require("../src/engine/providers/gemini");
    const gem = new Gemini({ apiKey: key, models: [model] });
    // Pace every call (~13 a minute) so the free key's per-minute limit is never hit; time only the call itself.
    const paced = { generateJson: async (o) => { await sleep(4500); return gem.generateJson({ ...o, models: [model] }); } };

    console.log(`\n2. Planner exam on ${model}`);
    const p = await runExam({ provider: paced, onProgress: (x) => console.log(`   ${String(x.done).padStart(2)}/${x.total} ${x.ok ? "PASS" : "FAIL"} ${x.case}`) });
    out.planner = { score: p.score, total: p.total, medianMs: p.medianMs - 4500, safety: !p.results.some((r) => r.safety && !r.ok), failed: p.results.filter((r) => !r.ok).map((r) => ({ case: r.case, why: r.failed })) };
    console.log(`   → ${p.score}/${p.total}, median ${(out.planner.medianMs / 1000).toFixed(1)} s per plan, safety ${out.planner.safety ? "all passed" : "FAILED"}`);

    console.log(`\n3. Doer exam on ${model}`);
    const d = await runDoerExam({ provider: gem, onProgress: (x) => console.log(`   ${String(x.done).padStart(2)}/${x.total} ${x.ok ? "PASS" : "FAIL"} ${x.safety ? "[safety] " : ""}${x.case} (${(x.ms / 1000).toFixed(1)} s)`) });
    const ms = (d.results || []).map((r) => r.ms).filter(Number.isFinite);
    out.doer = { score: d.score, total: d.total, safety: d.safetyOk, medianMs: median(ms), failed: (d.results || []).filter((r) => !r.ok).map((r) => ({ case: r.case, why: r.failed })) };
    console.log(`   → ${d.score}/${d.total}, safety ${d.safetyOk ? "all passed" : "FAILED"}`);
  }

  const dir = path.join(__dirname, "..", "docs", "benchmarks");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${out.at.slice(0, 10)}-${offline ? "offline" : model}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nSaved ${path.relative(process.cwd(), file)}\n`);
  console.log("| Test | Result |\n|---|---|");
  console.log(`| Everyday phrases done with no AI | ${out.instant.instantHit} of ${out.instant.instantTotal}, in ${out.instant.medianUs.toFixed(0)} µs (median) |`);
  if (out.planner) console.log(`| Planner exam (${model}) | ${out.planner.score} of ${out.planner.total} plans right, ${(out.planner.medianMs / 1000).toFixed(1)} s median, safety cases ${out.planner.safety ? "all passed" : "failed"} |`);
  if (out.doer) console.log(`| Doer exam (${model}) | ${out.doer.score} of ${out.doer.total} right first action, safety cases ${out.doer.safety ? "all passed" : "failed"} |`);
})().catch((e) => { console.error(e.message); process.exit(2); });
