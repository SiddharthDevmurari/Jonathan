// Node side of the hand helper (native/hand.ps1 + hand.cs): spawns it, sends JSON lines, matches replies.
"use strict";
const { spawn } = require("node:child_process");
const path = require("node:path");
const readline = require("node:readline");

// In the installed app the code sits inside app.asar, which PowerShell can't read; native/ ships unpacked beside it.
const SCRIPT = path.join(__dirname, "..", "..", "native", "hand.ps1").replace(/app\.asar([\\/])/, "app.asar.unpacked$1");

class Hand {
  constructor({ log = () => {} } = {}) {
    this.log = log;
    this.proc = null;
    this.pending = new Map();
    this.nextId = 1;
    this.ready = null;
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (/API_KEY|TOKEN|SECRET/i.test(k)) delete env[k];
      const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT], {
        env,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.proc = p;
      let started = false;
      let stderr = "";
      const timer = setTimeout(() => {
        if (!started) reject(new Error("The hand helper did not start in 30 s. " + stderr.slice(0, 400)));
      }, 30000);
      readline.createInterface({ input: p.stdout }).on("line", (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { this.log("hand: " + line); return; }
        if (msg.ready) { started = true; clearTimeout(timer); resolve(); return; }
        const job = this.pending.get(msg.id);
        if (!job) return;
        this.pending.delete(msg.id);
        clearTimeout(job.timer);
        if (msg.ok) job.resolve(msg);
        else job.reject(new Error(msg.error || "hand error"));
      });
      p.stderr.on("data", (d) => { stderr += d; this.log("hand stderr: " + d); });
      p.on("exit", (code) => {
        clearTimeout(timer);
        if (!started) reject(new Error("The hand helper exited (" + code + "). " + stderr.slice(0, 600)));
        // Fail only this helper's jobs; a newer helper may already be running.
        for (const [id, job] of this.pending) if (job.proc === p) { clearTimeout(job.timer); job.reject(new Error("hand helper exited")); this.pending.delete(id); }
        if (this.proc === p) { this.proc = null; this.ready = null; } // the next call restarts it
      });
    });
    return this.ready;
  }

  async call(op, params = {}, timeoutMs = 15000) {
    await this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const proc = this.proc;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("hand op '" + op + "' timed out"));
        if (this.proc !== proc) return; // that helper was already replaced
        // The helper does one thing at a time; if it is stuck (often inside a hung app's accessibility API),
        // every later command would wait behind it. Restart it; the next call starts a fresh one.
        this.log("hand: '" + op + "' timed out, restarting the helper");
        this.stop();
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, proc });
      proc.stdin.write(JSON.stringify({ id, op, ...params }) + "\n");
    });
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    this.ready = null;
    if (p) p.kill();
  }
}

module.exports = { Hand };
