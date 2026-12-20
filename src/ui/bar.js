// Floating bar: type or talk, see what Jonathan is doing, change settings.
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
const bar = $("bar"), ask = $("ask"), statusEl = $("status"), dot = $("dot"), stepsEl = $("steps"), you = $("you");
let state = null;
let steps = [];
let busy = false;

// ------------------------------------------------------------------ size: the window follows the content
new ResizeObserver(() => J.invoke("resize", Math.ceil(document.body.scrollHeight))).observe(document.body);

// ------------------------------------------------------------------ status + steps
function setStatus(text, tone = "info") {
  statusEl.textContent = text || "";
  dot.className = "dot " + tone;
  bar.className = bar.className.replace(/\bis-\w+/g, "").trim() + " is-" + (tone === "ask" ? "wait" : tone);
  bar.classList.toggle("wait", tone === "ask" || tone === "wait");
}
function renderSteps() {
  stepsEl.hidden = steps.length === 0;
  const shown = steps.slice(plan.length ? -3 : -6);
  stepsEl.innerHTML = "";
  for (const s of shown) {
    const d = document.createElement("div");
    d.className = "step " + s.state;
    const mark = s.state === "done" ? "✓" : s.state === "blocked" ? "✕" : s.state === "wait" ? "?" : "";
    d.innerHTML = `<div class="s">${mark}</div><span class="l"></span><span class="t">${s.ms ? (s.ms / 1000).toFixed(1) + " s" : ""}</span>`;
    d.querySelector(".l").textContent = s.label;
    stepsEl.appendChild(d);
  }
}
// The planner's steps, ticked off as the doer reports plan_step.
let plan = [], planNow = 0;
function renderPlan() {
  const box = $("plan"), ol = $("planList");
  box.hidden = plan.length === 0;
  ol.innerHTML = "";
  plan.forEach((txt, i) => {
    const li = document.createElement("li");
    li.className = i + 1 < planNow ? "done" : i + 1 === planNow ? "now" : "";
    li.textContent = txt;
    ol.appendChild(li);
  });
}
J.on("plan", (p) => {
  if (p.steps) plan = p.steps;
  if (p.current) planNow = Math.max(planNow, p.current);
  if (p.finished) planNow = plan.length + 1;
  renderPlan();
});
J.on("status", ({ text, tone }) => setStatus(text, tone));
J.on("step", (s) => {
  const i = steps.findIndex((x) => x.id === s.id);
  if (i >= 0) steps[i] = { ...steps[i], ...s }; else steps.push(s);
  renderSteps();
});
J.on("task", ({ busy: b, text }) => {
  busy = b;
  bar.classList.toggle("busy", b);
  if (b) {
    steps = []; renderSteps();
    plan = []; planNow = 0; renderPlan();
    $("answer").hidden = true;
    $("setup").hidden = true; $("settings").hidden = true;
    you.hidden = false; you.innerHTML = ""; const y = document.createElement("b"); y.textContent = text; you.append("You: ", y);
    ask.value = ""; ask.placeholder = "Working… (Esc to stop)";
  } else {
    ask.placeholder = "Ask Jonathan…";
    showChoices(null);
  }
});
J.on("heard", ({ text }) => {
  you.hidden = false; you.innerHTML = ""; const y = document.createElement("b"); y.textContent = "“" + text + "”"; you.append("Heard: ", y);
});
// A question, optionally with choices you can click (or answer by number / name, typed or spoken).
const choicesEl = $("choices");
function showChoices(options) {
  choicesEl.innerHTML = "";
  choicesEl.hidden = !options || !options.length;
  (options || []).forEach((o, i) => {
    const b = document.createElement("button");
    b.className = "choice";
    b.innerHTML = `<b>${i + 1}</b><span></span>`;
    b.querySelector("span").textContent = o;
    b.onclick = () => { showChoices(null); J.invoke("run", o); };
    choicesEl.appendChild(b);
  });
}
J.on("ask", ({ question, options }) => {
  setStatus(question, "ask");
  showChoices(options);
  ask.placeholder = options && options.length ? "Click one, or type its number…" : "Type your answer…";
  ask.focus();
});

// Answer card: short lines, "- " bullets, "1. " ranked items, **bold**. Built with DOM nodes (never innerHTML from the model).
function inline(el, text) {
  text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) { const s = document.createElement("strong"); s.textContent = part.slice(2, -2); el.appendChild(s); }
    else if (part) el.appendChild(document.createTextNode(part));
  });
}
J.on("answer", ({ title, text }) => {
  $("answerTitle").textContent = title || "Answer";
  const body = $("answerBody");
  body.innerHTML = "";
  for (const raw of String(text || "").split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (m) {
      const row = document.createElement("div"); row.className = "li";
      const k = document.createElement("span"); k.textContent = m[1] ? "•" : m[2] + ".";
      const v = document.createElement("span"); inline(v, m[3]);
      row.append(k, v); body.appendChild(row);
    } else { const p = document.createElement("p"); inline(p, line.replace(/^#+\s*/, "")); body.appendChild(p); }
  }
  $("answer").hidden = false;
});
$("answerClose").onclick = () => { $("answer").hidden = true; };
J.on("notice", ({ text, tone }) => setStatus(text, tone || "info"));
J.on("focus-input", () => { ask.focus(); ask.select(); });
J.on("open-settings", () => togglePanel("settings", true));

// ------------------------------------------------------------------ typing
ask.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && ask.value.trim()) {
    const t = ask.value.trim();
    ask.value = "";
    showChoices(null);
    J.invoke("run", t);
  } else if (e.key === "Escape") {
    if (busy || listening) J.invoke("stop");
    else J.invoke("hide");
  }
});
$("stop").onclick = () => J.invoke("stop");

// ------------------------------------------------------------------ mode chip
const MODES = ["careful", "handsfree", "everything"];
const MODE_LABEL = { careful: "Careful", handsfree: "Hands-free", everything: "Every step" };
const MODE_HINT = {
  careful: "Asks before sending, paying, deleting, posting, installing, running commands and closing things.",
  handsfree: "Asks only before sending, paying, deleting, posting, installing and running commands. Never off.",
  everything: "Asks before every click and keystroke.",
};
$("mode").onclick = () => {
  const i = (MODES.indexOf(state.settings.mode) + 1) % MODES.length;
  J.invoke("settings", { mode: MODES[i] });
};

// ------------------------------------------------------------------ panels
function togglePanel(id, force) {
  for (const p of ["settings", "setup"]) if (p !== id) $(p).hidden = true;
  $(id).hidden = force === undefined ? !$(id).hidden : !force;
  if (id === "settings" && !$(id).hidden) loadLocal();
}
$("gear").onclick = () => togglePanel("settings");
document.querySelectorAll(".link").forEach((a) => (a.onclick = () => J.invoke("open-logs", a.dataset.url)));

function applyState(s) {
  state = s;
  const st = s.settings;
  const chip = $("mode");
  chip.textContent = st.dryRun ? "Practice" : MODE_LABEL[st.mode] || st.mode;
  chip.className = "chip " + (st.dryRun ? "dry" : st.mode);
  $("modeHint").textContent = MODE_HINT[st.mode] || "";
  document.querySelectorAll(".seg").forEach((seg) => {
    seg.querySelectorAll("span").forEach((sp) => sp.classList.toggle("on", st[seg.dataset.key] === sp.dataset.v));
  });
  document.querySelectorAll(".tog").forEach((t) => t.classList.toggle("on", !!st[t.dataset.key]));
  renderAi();
  $("hk").textContent = `${s.hotkeys.bar} type · ${s.hotkeys.talk} talk · Esc stop`;
  ask.placeholder = busy ? ask.placeholder : `Ask Jonathan…   (${s.hotkeys.talk} to talk)`;
  const rules = $("rules");
  rules.innerHTML = "";
  const rl = (st.approvePhrases || []).map((p) => ({ t: `Saying “${p}” approves`, p }));
  if (!rl.length) rules.innerHTML = `<li class="empty">None. Say "from now on when I say bhej do, send it".</li>`;
  rl.forEach((r) => {
    const li = document.createElement("li");
    li.textContent = r.t;
    const b = document.createElement("button"); b.textContent = "✕"; b.title = "Remove";
    b.onclick = () => J.invoke("settings", { approvePhrases: st.approvePhrases.filter((x) => x !== r.p) });
    li.appendChild(b); rules.appendChild(li);
  });
  const mem = $("memory");
  mem.innerHTML = "";
  if (!s.memory.length) mem.innerHTML = `<li class="empty">Nothing yet. Say "remember that Rahul means Rahul Sharma".</li>`;
  s.memory.forEach((m, i) => {
    const li = document.createElement("li");
    li.textContent = m;
    const b = document.createElement("button"); b.textContent = "✕"; b.title = "Forget"; b.onclick = () => J.invoke("forget", i);
    li.appendChild(b); mem.appendChild(li);
  });
  renderPlanner();
  if (!s.settings.disclosureSeen) {
    togglePanel("setup", true);
    const anyKey = s.ai.list.some((p) => p.hasKey);
    $("keyBlock").hidden = !!s.key.source;
    $("keysHint").textContent = s.key.source === "env" ? "Using your GEMINI_API_KEY." : anyKey ? "Key saved." : "Without a key only quick commands work.";
  }
}
document.querySelectorAll(".seg").forEach((seg) => {
  seg.addEventListener("click", (e) => { const v = e.target.dataset.v; if (v) J.invoke("settings", { [seg.dataset.key]: v }); });
});
document.querySelectorAll(".tog").forEach((t) => (t.onclick = () => J.invoke("settings", { [t.dataset.key]: !state.settings[t.dataset.key] })));
$("model").onchange = (e) => {
  const m = e.target.value;
  if (aiView === "gemini") J.invoke("settings", { models: [m, ...state.availableModels.filter((x) => x !== m)] });
  else J.invoke("ai-use", aiView, m);
};

// AI service: Gemini first and recommended; any other only after it passes Jonathan's test with your key.
let aiView = null, aiTesting = null;
const aiInfo = (id) => state.ai.list.find((p) => p.id === id);
function aiLabel(p) {
  if (p.id === "gemini") return `${p.name}  ·  Recommended, free`;
  if (!p.hasKey) return `${p.name}  ·  needs a key`;
  if (!p.exam) return `${p.name}  ·  test needed`;
  return `${p.name}  ·  ${p.exam.passed ? "passed the test ✓" : "failed the test"}`;
}
function renderAi() {
  const a = state.ai;
  if (!aiView || !aiInfo(aiView)) aiView = a.active;
  const p = aiInfo(aiView);
  const sel = $("aiSel");
  sel.innerHTML = "";
  for (const x of a.list) {
    const o = document.createElement("option");
    o.value = x.id; o.textContent = aiLabel(x); o.selected = x.id === aiView;
    sel.appendChild(o);
  }
  // Model list for the service being looked at.
  const ms = $("model");
  ms.innerHTML = "";
  const list = p.id === "gemini" ? state.availableModels : p.models;
  const cur = p.id === "gemini" ? state.settings.models[0] : p.model;
  for (const m of list) {
    const o = document.createElement("option");
    o.value = m; o.textContent = m + (p.id === "gemini" && m === state.availableModels[0] ? " (default, fastest)" : "");
    o.selected = m === cur;
    ms.appendChild(o);
  }
  ms.disabled = !list.length;
  // Key row for that service.
  $("keyLabel").textContent = p.id === "gemini" ? "Gemini key" : `${p.name} key`;
  const ks = $("keyState");
  if (p.id === "gemini") ks.textContent = state.key.source === "env" ? "from GEMINI_API_KEY ✓" : state.key.source === "saved" ? "saved on this PC ✓" : "missing: add one";
  else ks.textContent = p.hasKey ? "saved on this PC ✓" : "missing: paste one below";
  ks.className = "hint " + ((p.id === "gemini" ? state.key.source : p.hasKey) ? "ok" : "bad");
  $("keyClear").hidden = p.id === "gemini" ? state.key.source !== "saved" : !p.hasKey;
  if (!aiTesting) aiHintFor(p);
}
function aiHintFor(p) {
  const h = $("aiHint"), b = $("aiTest"), a = state.ai;
  b.hidden = true; h.className = "hint";
  if (p.id === "gemini") {
    h.textContent = (a.using === "gemini" ? "In use. " : "") + "The best fit for Jonathan: free, fastest, voice included, and the one he's tuned on.";
    return;
  }
  if (!p.hasKey) { h.textContent = `${p.note} Paste a ${p.name} key below to try it. Gemini stays in use until then.`; return; }
  if (!p.exam) {
    h.textContent = `Before Jonathan uses ${p.name}, it must pass his test: 20 practice requests on your key (a few cents). Gemini stays in use until it passes.`;
    b.hidden = false; b.textContent = "Run the test"; return;
  }
  const e = p.exam, ms = e.medianMs ? ` · about ${(e.medianMs / 1000).toFixed(1)} s per step` : "";
  if (!e.passed) {
    h.textContent = `Failed the test (${e.score}/${e.total}${e.safetyOk === false ? ", a safety case failed" : ""}): ${(e.failed || [])[0] || ""}. Jonathan won't use this model; try another, or stay on Gemini.`;
    h.className = "hint bad"; b.hidden = false; b.textContent = "Test again"; return;
  }
  h.className = "hint ok";
  h.textContent = a.using === p.id
    ? `In use · passed ${e.score}/${e.total}${ms}. ${p.voice ? "" : "Voice still uses your Gemini key. "}Gemini remains the recommended choice (free).`
    : `Passed ${e.score}/${e.total}${ms}. Pick it above to use it.`;
}
$("aiSel").onchange = async (e) => {
  aiView = e.target.value;
  renderAi();
  const p = aiInfo(aiView);
  if (aiView === "gemini" || (p.hasKey && p.exam && p.exam.passed)) await J.invoke("ai-use", aiView, p.model);
};
async function runAiTest(id, hintEl) {
  if (aiTesting) return;
  aiTesting = id;
  $("aiTest").disabled = true; $("setupTest").disabled = true;
  hintEl.className = "hint"; hintEl.textContent = "Starting the test…";
  const r = await J.invoke("ai-test", id);
  aiTesting = null;
  $("aiTest").disabled = false; $("setupTest").disabled = false;
  if (!r || !r.ok) { hintEl.textContent = (r && r.error) || "The test didn't run."; hintEl.className = "hint bad"; return; }
  const res = r.result, p = aiInfo(id) || { name: id, model: "" };
  if (res.passed) await J.invoke("ai-use", id, p.model); // you asked to test it: use it now that it passed
  hintEl.textContent = res.passed ? `${p.name} passed (${res.score}/${res.total}) and is now in use.` : `${p.name} failed (${res.score}/${res.total}): ${res.failed[0] || ""}. Staying on Gemini.`;
  hintEl.className = "hint " + (res.passed ? "ok" : "bad");
}
$("aiTest").onclick = () => runAiTest(aiView, $("aiHint"));
J.on("ai-test-progress", (p) => {
  const el = $("setupTestRow").hidden ? $("aiHint") : $("keyMsg");
  el.className = "hint";
  el.textContent = `Testing ${p.model}: ${p.text || ""}`;
});
// Planner choice: Gemini, or a local Ollama model that passed the planner exam.
let local = { models: [], exams: {} };
async function loadLocal() {
  const r = await J.invoke("local-models");
  local = r || local;
  renderPlanner();
}
function examLabel(e) {
  if (!e) return "not tested";
  return e.passed ? `passed ${e.score}/${e.total}, ${(e.medianMs / 1000).toFixed(1)} s` : `failed ${e.score}/${e.total}`;
}
function renderPlanner() {
  const sel = $("plannerSel"); if (!sel || !state) return;
  const cur = state.settings.plannerLocal || "";
  const want = sel.dataset.want != null ? sel.dataset.want : cur;
  sel.innerHTML = "";
  const add = (v, t) => { const o = document.createElement("option"); o.value = v; o.textContent = t; o.selected = v === want; sel.appendChild(o); };
  add("", "Gemini (cloud, fastest)");
  for (const m of local.models) add(m, `${m}  ·  ${examLabel(local.exams[m])}`);
  showPlannerHint(want);
}
function showPlannerHint(m) {
  const hint = $("plannerHint"), btn = $("examBtn");
  const e = local.exams[m];
  btn.hidden = !m;
  btn.textContent = e ? "Test again" : "Test it";
  if (!m) { hint.textContent = local.error ? "Ollama isn't running, so only Gemini is available." : "Plans with Gemini."; hint.className = "hint"; return; }
  if (e && e.passed) { hint.textContent = m === state.settings.plannerLocal ? `In use. Passed ${e.score}/${e.total}, about ${(e.medianMs / 1000).toFixed(1)} s per plan.` : "Passed the test."; hint.className = "hint ok"; }
  else if (e) { hint.textContent = `Not allowed: ${e.reasons.join("; ")}.`; hint.className = "hint bad"; }
  else { hint.textContent = "Not tested yet. It takes about a minute: 10 real requests, checked automatically."; hint.className = "hint"; }
}
$("plannerSel").onchange = (e) => {
  const m = e.target.value;
  e.target.dataset.want = m;
  const ex = local.exams[m];
  if (!m || (ex && ex.passed)) { delete e.target.dataset.want; J.invoke("settings", { plannerLocal: m }); }
  showPlannerHint(m);
};
$("examBtn").onclick = async () => {
  const m = $("plannerSel").value; if (!m) return;
  $("examBtn").disabled = true;
  const r = await J.invoke("exam", m);
  $("examBtn").disabled = false;
  if (!r || !r.ok) { $("plannerHint").textContent = (r && r.error) || "The test didn't run."; $("plannerHint").className = "hint bad"; return; }
  local.exams[m] = r.result;
  if (r.result.passed) { delete $("plannerSel").dataset.want; await J.invoke("settings", { plannerLocal: m }); }
  renderPlanner();
};
J.on("exam-progress", (p) => { $("plannerHint").textContent = `Testing ${p.model}: ${p.text}`; $("plannerHint").className = "hint"; });

async function saveKey(input, msgEl) {
  const k = input.value.trim();
  if (!k) return;
  const kind = await J.invoke("key-kind", k);
  if (!kind.id) { msgEl.textContent = kind.error; msgEl.className = "hint bad"; return; }
  msgEl.textContent = `Looks like a ${kind.name} key. Checking it…`; msgEl.className = "hint";
  const r = await J.invoke("save-key", k);
  msgEl.className = "hint " + (r.ok ? "ok" : "bad");
  if (!r.ok) { msgEl.textContent = r.error; return; }
  input.value = "";
  if (r.provider === "gemini") { msgEl.textContent = "Gemini key works and is saved (encrypted with your Windows account)."; return; }
  aiView = r.provider;
  renderAi();
  msgEl.textContent = `${r.name} key works and is saved. Gemini is still recommended (free, with voice). To use ${r.name}, Jonathan tests it first: 20 practice requests, a few cents.`;
  if (msgEl === $("keyMsg")) $("setupTestRow").hidden = false;
}
$("setupTest").onclick = () => runAiTest(aiView, $("keyMsg"));
$("keySave").onclick = () => saveKey($("keyIn"), $("keyMsg"));
$("keySave2").onclick = () => saveKey($("keyIn2"), $("keyState"));
$("keyClear").onclick = () => J.invoke("clear-key", aiView || "gemini");
$("setupOk").onclick = () => { J.invoke("disclosure-ok"); togglePanel("setup", false); ask.focus(); };
$("logs").onclick = () => J.invoke("open-logs");

J.on("state", applyState);
J.invoke("state").then(applyState);

// ------------------------------------------------------------------ voice
// Records 16 kHz mono, ends on ~1.1 s of quiet after speech (noise floor adapts to the room), sends WAV to main.
let listening = null;
const mic = $("mic"), levelCv = $("level"), lctx = levelCv.getContext("2d");
mic.onclick = () => (listening ? stopListening(false) : startListening("command"));
J.on("listen", ({ purpose, chime }) => {
  if (!chime) return startListening(purpose || "command");
  playChime(); // let the chime finish first, so the mic does not take it for speech
  setTimeout(() => startListening(purpose || "command"), 320);
});

/** Two soft notes: "I heard my name, go ahead". About 0.25 s, quiet. */
function playChime() {
  try {
    const ctx = new AudioContext(), t = ctx.currentTime;
    [[660, 0], [880, 0.11]].forEach(([f, d]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(0.08, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14);
      o.connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.16);
    });
    setTimeout(() => ctx.close(), 600);
  } catch {}
}
J.on("listen-stop", () => listening && stopListening(false));

function drawLevel(v) {
  lctx.clearRect(0, 0, 36, 36);
  if (!listening) return;
  lctx.strokeStyle = "#07150a";
  lctx.lineWidth = 2;
  const h = Math.min(1, v * 12);
  lctx.beginPath();
  lctx.moveTo(8, 31); lctx.lineTo(8 + 20 * h, 31);
  lctx.stroke();
}

async function startListening(purpose) {
  if (listening) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    setStatus("I can't use the microphone. Check Windows Settings → Privacy → Microphone.", "error");
    return;
  }
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  const L = { purpose, stream, ctx, src, proc, chunks: [], floor: 0.004, speech: false, lastLoud: 0, t0: performance.now() };
  const maxMs = purpose === "confirm" ? 7000 : 15000;
  const noSpeechMs = purpose === "confirm" ? 7000 : purpose === "followup" ? 8000 : 6000;
  listening = L;
  mic.classList.add("live");
  bar.classList.add("listening");
  J.invoke("listening", true, purpose);
  setStatus(purpose === "confirm" ? "Listening for haan / nahi…" : purpose === "answer" ? "Listening for your answer…" : purpose === "followup" ? "Anything else? I'm listening…" : "Listening…", "listening");
  proc.onaudioprocess = (e) => {
    if (listening !== L) return;
    const d = e.inputBuffer.getChannelData(0);
    L.chunks.push(new Float32Array(d));
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    const rms = Math.sqrt(s / d.length);
    drawLevel(rms);
    const thr = Math.max(0.012, L.floor * 3.2);
    const now = performance.now();
    if (rms > thr) { L.speech = true; L.lastLoud = now; }
    else if (!L.speech) L.floor = L.floor * 0.92 + rms * 0.08;
    if (L.speech && now - L.lastLoud > 1100) stopListening(false);
    else if (!L.speech && now - L.t0 > noSpeechMs) stopListening(false);
    else if (now - L.t0 > maxMs) stopListening(false);
  };
  src.connect(proc);
  proc.connect(ctx.destination);
}

function stopListening(cancel) {
  const L = listening;
  if (!L) return;
  listening = null;
  mic.classList.remove("live");
  bar.classList.remove("listening");
  drawLevel(0);
  try { L.proc.disconnect(); L.src.disconnect(); } catch {}
  L.stream.getTracks().forEach((t) => t.stop());
  L.ctx.close();
  J.invoke("listening", false);
  if (cancel) { setStatus("Stopped listening.", "info"); return; }
  if (!L.speech) {
    if (L.purpose !== "followup") setStatus("I didn't hear anything. Press the mic or your talk key and speak.", "info");
    J.invoke("voice", null, L.purpose);
    return;
  }
  setStatus("Got it…", "thinking");
  J.invoke("voice", wavBase64(L.chunks, 16000), L.purpose);
}

function wavBase64(chunks, rate) {
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) {
    const x = Math.max(-1, Math.min(1, c[i]));
    v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
$("openHome").onclick = () => J.invoke("open-home");
