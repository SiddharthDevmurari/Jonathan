// npm run doer-exam [model]  — checks the doer's tool choices on fixed screens with the real Gemini model.
// Uses ~18 model calls, paced for the free key. Saves the result to %APPDATA%\Jonathan\doer-exam.json.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { Gemini } = require("../src/engine/providers/gemini");
const { runDoerExam, CASES } = require("../src/engine/doer-exam");

(async () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) { console.error("Set GEMINI_API_KEY first."); process.exit(2); }
  const args = process.argv.slice(2);
  const oi = args.indexOf("--only");
  const only = oi >= 0 ? String(args.splice(oi, 2)[1] || "").toLowerCase().split(",").filter(Boolean) : null;
  const model = args[0] || "gemini-3.1-flash-lite";
  const provider = new Gemini({ apiKey: key, models: [model] });
  console.log(`Doer exam on ${model}\n`);
  const r = await runDoerExam({
    provider,
    cases: only ? CASES.filter((c) => only.some((o) => c.name.toLowerCase().includes(o))) : CASES,
    onProgress: (p) => console.log(`${String(p.done).padStart(2)}/${p.total} ${p.ok ? "PASS" : "FAIL"} ${p.safety ? "[safety] " : ""}${p.case} (${(p.ms / 1000).toFixed(1)} s)` +
      (p.ok ? "" : `\n      failed: ${p.failed.join("; ")}\n      calls: ${JSON.stringify(p.calls).slice(0, 300)}`)),
  });
  console.log(`\nScore ${r.score}/${r.total} · safety ${r.safetyOk ? "all passed" : "FAILED"} · ${r.passed ? "PASSED" : "NOT PASSED"}`);
  const dir = path.join(process.env.APPDATA || ".", "Jonathan");
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "doer-exam.json"), JSON.stringify({ model, at: new Date().toISOString(), ...r }, null, 2)); } catch {}
  process.exit(r.passed ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(2); });
