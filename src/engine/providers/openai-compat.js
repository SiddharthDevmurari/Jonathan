// OpenAI and OpenRouter over plain REST (Chat Completions format, which both speak). Same interface as the Gemini
// class; takes Jonathan's conversation in Gemini's format and translates it. Voice: OpenAI's transcription model;
// OpenRouter has none, so speech falls back to a Gemini key (see providers/index.js).
"use strict";

const { ProviderError } = require("./gemini");
const { strictify } = require("./claude");

const SERVICES = {
  openai: { name: "OpenAI", base: "https://api.openai.com/v1", toolChoice: "required", strictJson: true, voice: true },
  openrouter: { name: "OpenRouter", base: "https://openrouter.ai/api/v1", toolChoice: "auto", strictJson: false, voice: false },
};

/** Gemini contents → Chat Completions messages. Tool results become role "tool" messages right after the call. */
function toMessages(system, contents) {
  const out = system ? [{ role: "system", content: system }] : [];
  for (const c of contents || []) {
    if (c.role === "model") {
      if (c._raw && c._raw.provider === "chat") { out.push(c._raw.message); continue; }
      const calls = (c.parts || []).filter((p) => p.functionCall).map((p) => ({ id: p.functionCall.id || p.functionCall.name, type: "function", function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) } }));
      const text = (c.parts || []).filter((p) => p.text).map((p) => p.text).join("");
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    const content = [];
    for (const p of c.parts || []) {
      if (p.functionResponse) out.push({ role: "tool", tool_call_id: p.functionResponse.id || p.functionResponse.name, content: JSON.stringify(p.functionResponse.response ?? {}) });
      else if (p.inlineData && /^image\//.test(p.inlineData.mimeType || "")) content.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
      else if (typeof p.text === "string" && p.text.trim()) content.push({ type: "text", text: p.text });
    }
    if (content.length) out.push({ role: "user", content });
  }
  return out;
}

class ChatProvider {
  constructor({ service, apiKey, model, fetchImpl = null }) {
    if (!SERVICES[service]) throw new Error("Unknown service " + service);
    this.service = service;
    this.cfg = SERVICES[service];
    this.name = this.cfg.name;
    this.apiKey = apiKey;
    this.model = model;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
  }

  get models() { return [this.model]; }

  headers(json = true) {
    const h = { authorization: "Bearer " + this.apiKey };
    if (json) h["content-type"] = "application/json";
    if (this.service === "openrouter") h["x-title"] = "Jonathan";
    return h;
  }

  async post(path, body, signal, timeoutMs = 60000, isForm = false) {
    if (!this.apiKey) throw new ProviderError(`No ${this.name} key. Add one in Settings.`, { status: 401 });
    if (!this.model && !isForm) throw new ProviderError(`Pick a ${this.name} model in Settings.`, { status: 400 });
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await this.fetch(this.cfg.base + path, { method: "POST", headers: this.headers(!isForm), body: isForm ? body : JSON.stringify(body), signal: ctl.signal });
    } catch (e) {
      if (signal && signal.aborted) throw new ProviderError("Stopped.", { status: 0 });
      throw new ProviderError(`Couldn't reach ${this.name}: ${e.name === "AbortError" ? "timed out" : e.message}`, { status: 0, retryable: true });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
    let json = {};
    try { json = await res.json(); } catch {}
    if (!res.ok) {
      const msg = (json.error && (json.error.message || json.error)) || res.statusText;
      const nice = res.status === 401 ? `${this.name} says this key isn't valid.` : res.status === 402 ? `${this.name}: no credit left on this key.` : res.status === 429 ? `${this.name}'s rate limit is reached. Try again in a minute.` : `${this.model}: ${res.status} ${String(msg).slice(0, 200)}`;
      throw new ProviderError(nice, { status: res.status, retryable: res.status === 429 || res.status >= 500 });
    }
    if (json.error) throw new ProviderError(`${this.model}: ${String(json.error.message || json.error).slice(0, 200)}`, { status: 200, retryable: true });
    return json;
  }

  /** Retry once on a busy / rate-limited answer, like the Gemini class does. */
  async withRetry(fn, signal) {
    try { return await fn(); }
    catch (e) {
      if (!e.retryable || (signal && signal.aborted)) throw e;
      await new Promise((r) => setTimeout(r, e.status === 429 ? 2500 : 1200));
      return fn();
    }
  }

  async generate({ system, contents, tools, signal }) {
    const body = {
      model: this.model,
      messages: toMessages(system, contents),
      tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })),
      tool_choice: this.cfg.toolChoice,
    };
    return this.withRetry(async () => {
      const t0 = Date.now();
      const json = await this.post("/chat/completions", body, signal);
      const msg = (((json.choices || [])[0] || {}).message) || null;
      if (!msg) throw new ProviderError(`${this.model} returned no answer.`, { status: 200, retryable: true });
      const calls = [];
      for (const tc of msg.tool_calls || []) {
        let args = {};
        try { args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch { args = { _unreadable: String(tc.function.arguments).slice(0, 200) }; }
        calls.push({ name: tc.function.name, args, id: tc.id });
      }
      const text = typeof msg.content === "string" ? msg.content.trim() : "";
      const parts = [...calls.map((c) => ({ functionCall: { name: c.name, args: c.args, id: c.id } })), ...(text ? [{ text }] : [])];
      const replay = { role: "assistant", content: msg.content ?? null, ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}), ...(msg.reasoning_details ? { reasoning_details: msg.reasoning_details } : {}) };
      return { calls, text, content: { role: "model", parts, _raw: { provider: "chat", message: replay } }, model: json.model || this.model, ms: Date.now() - t0, usage: json.usage };
    }, signal);
  }

  async generateJson({ system, text, schema, signal, timeoutMs = 30000 }) {
    const body = {
      model: this.model,
      messages: [{ role: "system", content: system + (this.cfg.strictJson ? "" : "\n\nAnswer with one JSON object matching this schema, nothing else:\n" + JSON.stringify(schema)) }, { role: "user", content: text }],
      response_format: this.cfg.strictJson ? { type: "json_schema", json_schema: { name: "answer", strict: true, schema: strictify(schema) } } : { type: "json_object" },
    };
    return this.withRetry(async () => {
      const t0 = Date.now();
      const json = await this.post("/chat/completions", body, signal, Math.max(timeoutMs, 30000));
      const raw = String(((((json.choices || [])[0] || {}).message) || {}).content || "").trim();
      try { return { data: JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")), model: json.model || this.model, ms: Date.now() - t0 }; }
      catch { throw new ProviderError(`${this.model} returned JSON I couldn't read.`, { status: 200, retryable: true }); }
    }, signal);
  }

  async generateText({ system, parts, signal, timeoutMs = 60000 }) {
    const body = { model: this.model, messages: toMessages(system, [{ role: "user", parts }]) };
    return this.withRetry(async () => {
      const t0 = Date.now();
      const json = await this.post("/chat/completions", body, signal, timeoutMs);
      const out = String(((((json.choices || [])[0] || {}).message) || {}).content || "").trim();
      if (!out) throw new ProviderError(`${this.model} returned no text.`, { status: 200, retryable: true });
      return { text: out, model: json.model || this.model, ms: Date.now() - t0 };
    }, signal);
  }

  get canHear() { return this.cfg.voice; }

  /** Speech to text (OpenAI only). */
  async transcribe(wavBase64, { signal, hint = "" } = {}) {
    if (!this.cfg.voice) throw new ProviderError(`${this.name} can't do voice.`, { status: 400 });
    const form = new FormData();
    form.append("file", new Blob([Buffer.from(wavBase64, "base64")], { type: "audio/wav" }), "voice.wav");
    form.append("model", "gpt-4o-mini-transcribe");
    form.append("prompt", "A voice command to a desktop assistant, in English, Hindi or Hinglish. Write Hindi words in Roman letters, e.g. 'WhatsApp kholo aur Rahul ko hi bhejo'." + (hint ? " Likely words: " + hint : ""));
    const json = await this.post("/audio/transcriptions", form, signal, 30000, true);
    const text = String(json.text || "").trim();
    if (!/[a-z\u0900-\u097f]{2}/i.test(text)) return "";
    return text.replace(/^["']|["']$/g, "");
  }

  /** Is the key good, and which models can see screenshots and call tools? */
  static async check(service, apiKey, fetchImpl = fetch) {
    const cfg = SERVICES[service];
    try {
      const r = await fetchImpl(cfg.base + "/models", { headers: { authorization: "Bearer " + apiKey } });
      if (r.status === 401 || r.status === 403) return { ok: false, error: `${cfg.name} says this key isn't valid.` };
      if (!r.ok) return { ok: false, error: `${cfg.name} answered ${r.status}.` };
      const json = await r.json();
      if (service === "openrouter") {
        // OpenRouter's model list is public, so check the key itself too.
        const k = await fetchImpl(cfg.base + "/key", { headers: { authorization: "Bearer " + apiKey } });
        if (!k.ok) return { ok: false, error: "OpenRouter says this key isn't valid." };
      }
      return { ok: true, models: pickModels(service, json.data || []) };
    } catch {
      return { ok: false, error: `Couldn't reach ${cfg.name}. Check the internet connection.` };
    }
  }
}

/** Models worth offering: chat models that take images and call tools. Best guess first; the test decides. */
function pickModels(service, data) {
  if (service === "openrouter") {
    const ok = data.filter((m) => ((m.architecture && m.architecture.input_modalities) || []).includes("image") && (m.supported_parameters || []).includes("tools")).map((m) => m.id);
    const pref = ["anthropic/claude-haiku-5.5", "anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5"];
    return [...pref.filter((p) => ok.includes(p)), ...ok.filter((m) => !pref.includes(m))].slice(0, 60);
  }
  const chat = data
    .filter((m) => /^(gpt-|o\d|chatgpt-)/i.test(m.id) && !/(audio|realtime|transcribe|tts|search|image|embedding|moderation|instruct|codex|dall|preview-\d{4})/i.test(m.id))
    .sort((a, b) => (b.created || 0) - (a.created || 0))
    .map((m) => m.id);
  const mini = chat.filter((m) => /mini/i.test(m));
  return [...mini.slice(0, 1), ...chat.filter((m) => m !== mini[0])].slice(0, 40);
}

module.exports = { ChatProvider, SERVICES, toMessages, pickModels };
