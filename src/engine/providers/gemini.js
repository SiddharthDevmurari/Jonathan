// Google Gemini over plain REST (no SDK). Free-tier aware: on 429/503 it waits briefly or falls back to the next model.
"use strict";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ProviderError extends Error {
  constructor(message, { status, retryable } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

function toGeminiSchema(s) {
  if (!s || typeof s !== "object") return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "type") out.type = String(v).toUpperCase();
    else if (k === "properties") out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    else if (k === "items") out.items = toGeminiSchema(v);
    else out[k] = v;
  }
  return out;
}

class Gemini {
  constructor({ apiKey, models = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-flash-lite-latest"], sttModel = "gemini-3.1-flash-lite", onFallback = () => {} }) {
    this.apiKey = apiKey;
    this.models = models;
    this.sttModel = sttModel;
    this.onFallback = onFallback;
    this.active = 0; // index of the model in use; sticky after a fallback for a few minutes
    this.coolUntil = new Map();
  }

  get model() { return this.models[this.active]; }

  async post(model, body, signal, timeoutMs = 45000) {
    if (!this.apiKey) throw new ProviderError("No Gemini API key. Add one in Settings or set GEMINI_API_KEY.", { status: 401 });
    const ctl = new AbortController();
    const onAbort = () => ctl.abort();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(BASE + model + ":generateContent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
    } catch (e) {
      if (signal && signal.aborted) throw new ProviderError("Stopped.", { status: 0 });
      throw new ProviderError(`Couldn't reach Google (${model}): ${e.name === "AbortError" ? "timed out" : e.message}`, { status: 0, retryable: true });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
    let json = {};
    try { json = await res.json(); } catch {}
    if (!res.ok) {
      const msg = (json.error && json.error.message) || res.statusText;
      let retryS = 0;
      for (const d of (json.error && json.error.details) || []) if (d.retryDelay) retryS = parseFloat(d.retryDelay) || 0;
      const e = new ProviderError(`${model}: ${res.status} ${msg.slice(0, 200)}`, { status: res.status, retryable: res.status === 429 || res.status >= 500 });
      e.retryS = retryS;
      throw e;
    }
    return json;
  }

  /** Try the active model, then the fallbacks. */
  async withFallback(fn, signal) {
    let lastErr;
    const order = [...this.models.keys()].sort((a, b) => (a === this.active ? -1 : b === this.active ? 1 : a - b));
    for (const i of order) {
      const m = this.models[i];
      if ((this.coolUntil.get(m) || 0) > Date.now()) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fn(m);
          if (i !== this.active) { this.active = i; this.onFallback(m); }
          return r;
        } catch (e) {
          lastErr = e;
          if (signal && signal.aborted) throw e;
          if (!e.retryable) throw e;
          if (e.status === 429 && e.retryS > 8) { this.coolUntil.set(m, Date.now() + e.retryS * 1000); break; }
          if (attempt === 0) await sleep(e.status === 429 ? Math.max(1500, (e.retryS || 2) * 1000) : 1200);
        }
      }
    }
    if (lastErr && lastErr.status === 429) throw new ProviderError("Google's free limit is used up for now. Try again in a minute.", { status: 429 });
    throw lastErr || new ProviderError("No model available.");
  }

  /**
   * One planning step. contents = Gemini contents array (this class's own format).
   * Returns { calls:[{name,args,id}], text, content, model, ms }.
   */
  async generate({ system, contents, tools, signal }) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.parameters) })) }],
      toolConfig: { functionCallingConfig: { mode: "ANY" } },
      generationConfig: { temperature: 0.2 },
    };
    return this.withFallback(async (model) => {
      const t0 = Date.now();
      const json = await this.post(model, body, signal);
      const cand = (json.candidates || [])[0];
      if (!cand || !cand.content) {
        const why = (cand && cand.finishReason) || (json.promptFeedback && json.promptFeedback.blockReason) || "empty reply";
        throw new ProviderError(`${model} returned no answer (${why}).`, { status: 200, retryable: true });
      }
      const parts = cand.content.parts || [];
      const calls = parts.filter((p) => p.functionCall).map((p) => ({ name: p.functionCall.name, args: p.functionCall.args || {}, id: p.functionCall.id }));
      const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
      return { calls, text, content: { role: "model", parts }, model, ms: Date.now() - t0, usage: json.usageMetadata };
    }, signal);
  }

  /**
   * A structured (JSON) answer, used by the planner. models = which models to try, in order.
   * Returns { data, model, ms }.
   */
  async generateJson({ system, text, schema, signal, models, timeoutMs = 20000 }) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: toGeminiSchema(schema) },
    };
    let lastErr;
    for (const model of models && models.length ? models : this.models) {
      const t0 = Date.now();
      try {
        const json = await this.post(model, body, signal, timeoutMs);
        const parts = ((((json.candidates || [])[0] || {}).content || {}).parts || []).filter((p) => p.text && !p.thought);
        const raw = parts.map((p) => p.text).join("").trim();
        return { data: JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")), model, ms: Date.now() - t0 };
      } catch (e) {
        if (signal && signal.aborted) throw e;
        lastErr = e;
      }
    }
    throw lastErr || new ProviderError("No planner model available.");
  }

  /** Plain text out (writing, image questions). parts = Gemini parts (text / inlineData). Tries models in order. */
  async generateText({ system, parts, signal, models, timeoutMs = 60000, temperature = 0.3 }) {
    const body = { contents: [{ role: "user", parts }], generationConfig: { temperature } };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    let lastErr;
    for (const model of models && models.length ? models : this.models) {
      const t0 = Date.now();
      try {
        // Full Flash models think by default (10+ s); a low level keeps rewrites quick. Lite models are already minimal.
        const b = /flash(?!-lite)/.test(model) && !/lite/.test(model) ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: "low" } } } : body;
        const json = await this.post(model, b, signal, timeoutMs);
        const out = ((((json.candidates || [])[0] || {}).content || {}).parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
        if (!out) throw new ProviderError(`${model} returned no text.`, { status: 200, retryable: true });
        return { text: out, model, ms: Date.now() - t0 };
      } catch (e) {
        if (signal && signal.aborted) throw e;
        lastErr = e;
      }
    }
    if (lastErr && lastErr.status === 429) throw new ProviderError("Google's free limit is used up for now. Try again in a minute.", { status: 429 });
    throw lastErr || new ProviderError("No model available.");
  }

  /** Speech to text for Hindi / English / Hinglish. */
  async transcribe(wavBase64, { signal, hint = "" } = {}) {
    const body = {
      contents: [{
        role: "user",
        parts: [
          { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
          {
            text:
              "Transcribe this voice command exactly as spoken. The speaker may use English, Hindi or Hinglish. " +
              "Write Hindi words in Roman (Latin) letters, e.g. 'WhatsApp kholo aur Rahul ko hi bhejo'. " +
              "Keep app names and people's names as spoken. Output only the transcript, nothing else. " +
              "If there is no speech, output exactly: <silence>" + (hint ? "\nLikely words: " + hint : ""),
          },
        ],
      }],
      generationConfig: { temperature: 0 },
    };
    const json = await this.withFallback((m) => this.post(m === this.models[this.active] ? this.sttModel : m, body, signal, 30000), signal);
    const text = ((((json.candidates || [])[0] || {}).content || {}).parts || []).map((p) => p.text || "").join("").trim();
    if (/^<silence>$/i.test(text) || !/[a-z\u0900-\u097f]{2}/i.test(text)) return ""; // "00:00", "...", "♪" = noise
    return text.replace(/^["']|["']$/g, "");
  }
}

/** Build a functionResponse part. */
function functionResponse(call, response) {
  const fr = { name: call.name, response };
  if (call.id) fr.id = call.id;
  return { functionResponse: fr };
}

module.exports = { Gemini, ProviderError, functionResponse, toGeminiSchema };
