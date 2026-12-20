// "Hey Jonathan": runs native/wake.ps1 (Windows' own offline speech recognizer) and calls onWake when it
// hears a wake phrase. Nothing is recorded or sent anywhere; the recognizer only knows a few phrases.
"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");

const SCRIPT = path.join(__dirname, "..", "..", "native", "wake.ps1").replace("app.asar", "app.asar.unpacked");
// Measured on a laptop mic (wake.ps1 -Diag): real wake phrases scored 0.52 to 0.95; other speech was rejected or
// forced into a wake guess scoring at most 0.28 (near misses at most 0.03). A false wake only starts listening.
const MIN_CONFIDENCE = { prefixed: 0.45, bare: 0.6, near: 0.4 }; // "jonathan" alone must be clearer than "hey jonathan"
const COOLDOWN_MS = 2500;

/** One stdout line → an event, or null. Pure, so it can be tested. */
function parseLine(line) {
  const s = String(line || "").trim();
  let m;
  if ((m = /^READY\s*(\S*)/.exec(s))) return { type: "ready", culture: m[1] || "" };
  if ((m = /^(HEARD|NEAR)\s+([\d.]+)\s+(.+)$/.exec(s))) return { type: "heard", near: m[1] === "NEAR", confidence: Number(m[2]), text: m[3].trim().toLowerCase() };
  if ((m = /^ERROR\s+(.+)$/.exec(s))) return { type: "error", message: m[1] };
  return null;
}

/** Should this "heard" event wake Jonathan? `state` = { busy, listening, speakingUntil, lastWake, now }. */
function shouldWake(ev, state = {}) {
  if (!ev || ev.type !== "heard") return false;
  const now = state.now ?? Date.now();
  const bare = ev.text === "jonathan";
  if (ev.near && bare) return false; // a rejected bare name is too weak
  if (ev.confidence < (ev.near ? MIN_CONFIDENCE.near : bare ? MIN_CONFIDENCE.bare : MIN_CONFIDENCE.prefixed)) return false;
  if (state.listening) return false; // already listening
  if (now < (state.speakingUntil || 0) + 400) return false; // my own voice saying "Jonathan"
  if (now - (state.lastWake || 0) < COOLDOWN_MS) return false;
  return true;
}

class WakeWord {
  /** @param {{ onWake: Function, onStatus?: Function, getState?: Function, spawnFn?: Function }} o */
  constructor({ onWake, onStatus = () => {}, getState = () => ({}), spawnFn = spawn }) {
    Object.assign(this, { onWake, onStatus, getState, spawnFn });
    this.proc = null; this.wanted = false; this.restarts = 0; this.lastWake = 0; this.status = "off";
  }

  start() {
    this.wanted = true;
    if (this.proc || process.platform !== "win32") return;
    let p;
    try {
      p = this.spawnFn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) { this.setStatus("error", String(e.message || e)); return; }
    this.proc = p;
    this.setStatus("starting");
    let buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { this.handle(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    p.stderr.on("data", () => {});
    p.on("error", (e) => this.setStatus("error", String(e.message || e)));
    p.on("exit", (code) => {
      this.proc = null;
      if (!this.wanted) return this.setStatus("off");
      if (code === 3 || code === 4) return; // no recognizer / no microphone: the ERROR line already said why
      if (this.restarts++ < 5) setTimeout(() => this.wanted && this.start(), 1000 * this.restarts);
      else this.setStatus("error", "The wake word stopped working. Turn it off and on again.");
    });
  }

  handle(line) {
    const ev = parseLine(line);
    if (!ev) return;
    if (ev.type === "ready") { this.restarts = 0; this.setStatus("on", ev.culture); return; }
    if (ev.type === "error") { this.setStatus("error", ev.message); return; }
    const st = { ...this.getState(), lastWake: this.lastWake, now: Date.now() };
    if (shouldWake(ev, st)) { this.lastWake = st.now; this.onWake(ev); }
  }

  send(cmd) { try { this.proc && this.proc.stdin.write(cmd + "\n"); } catch {} }
  pause() { this.send("pause"); }
  resume() { this.send("resume"); }

  stop() {
    this.wanted = false;
    if (!this.proc) return this.setStatus("off");
    this.send("quit");
    const p = this.proc;
    setTimeout(() => { try { p.kill(); } catch {} }, 1500);
  }

  setStatus(status, detail = "") { this.status = status; this.detail = detail; this.onStatus(status, detail); }
}

module.exports = { WakeWord, parseLine, shouldWake, MIN_CONFIDENCE };
