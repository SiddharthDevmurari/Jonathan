// Local models through Ollama (http://127.0.0.1:11434), used for the planner: free, offline, no rate limits.
// Structured output: Ollama's `format` takes a JSON schema, so the reply always parses.
"use strict";

class Ollama {
  constructor({ host = process.env.OLLAMA_HOST || "http://127.0.0.1:11434", keepAlive = "30m" } = {}) {
    this.host = /^https?:\/\//.test(host) ? host.replace(/\/$/, "") : "http://" + host;
    this.keepAlive = keepAlive;
  }

  async request(path, body, { signal, timeoutMs = 60000 } = {}) {
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(this.host + path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
        redirect: "error",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Ollama: ${res.status} ${json.error || res.statusText}`);
      return json;
    } catch (e) {
      if (signal && signal.aborted) throw new Error("Stopped.");
      if (e.name === "AbortError") throw new Error("Ollama timed out (is the model still loading?)");
      if (/fetch failed|ECONNREFUSED/.test(String(e.message))) throw new Error("Ollama isn't running. Start the Ollama app.");
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }

  async models() {
    const j = await this.request("/api/tags", null, { timeoutMs: 4000 });
    return (j.models || []).map((m) => m.name);
  }

  /** Load a model into memory ahead of time, so the first plan isn't slow. */
  warm(model) {
    return this.request("/api/generate", { model, prompt: "", keep_alive: this.keepAlive }, { timeoutMs: 120000 }).catch(() => {});
  }

  /** Same contract as Gemini.generateJson. */
  async generateJson({ system, text, schema, signal, model, timeoutMs = 45000 }) {
    const t0 = Date.now();
    const j = await this.request("/api/chat", {
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: text }],
      format: schema,
      stream: false,
      think: false,
      keep_alive: this.keepAlive,
      options: { temperature: 0, num_ctx: 8192, num_predict: 700 },
    }, { signal, timeoutMs });
    const raw = ((j.message && j.message.content) || "").trim();
    return { data: JSON.parse(raw), model: "ollama:" + model, ms: Date.now() - t0 };
  }
}

module.exports = { Ollama };
