// Anthropic Claude through the official SDK. Speaks the same interface as the Gemini class (generate, generateJson,
// generateText), and takes Jonathan's conversation in Gemini's format, translating it on the way in and out.
// No voice: Claude doesn't take audio, so speech-to-text falls back to a Gemini key (see providers/index.js).
"use strict";

const AnthropicSdk = require("@anthropic-ai/sdk");
const { ProviderError } = require("./gemini");
const Anthropic = AnthropicSdk.default || AnthropicSdk;

const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
// Server-side refusal fallback exists for Opus 5.5 and Sonnet 5.5 (not Haiku).
const HAS_FALLBACK = /^claude-(opus|sonnet)-5-5$/;
// Jonathan trims old screenshots from the conversation, which edits earlier turns. "drop_block" makes the API drop
// any thinking block that edit invalidated instead of answering 400.
const BETA_BINDING = "thinking-binding-controls-2026-08-01";
const BETA_FALLBACK = "server-side-fallback-2026-07-01";
// Pinned so an ANTHROPIC_BASE_URL set on the PC can never send the user's key somewhere else.
const BASE_URL = "https://api.anthropic.com";

/** Gemini parts → Claude content blocks. Tool results first (Claude requires it), then text and images. */
function userBlocks(parts) {
  const results = [], rest = [];
  for (const p of parts || []) {
    if (p.functionResponse) {
      const r = p.functionResponse.response;
      results.push({ type: "tool_result", tool_use_id: p.functionResponse.id || p.functionResponse.name, content: JSON.stringify(r ?? {}), ...(r && r.ok === false ? { is_error: true } : {}) });
    } else if (p.inlineData && /^image\//.test(p.inlineData.mimeType || "")) {
      rest.push({ type: "image", source: { type: "base64", media_type: p.inlineData.mimeType, data: p.inlineData.data } });
    } else if (typeof p.text === "string" && p.text.trim()) {
      rest.push({ type: "text", text: p.text });
    }
  }
  return [...results, ...rest];
}

/** Gemini contents → Claude messages. A model turn this class produced is replayed exactly as Claude sent it. */
function toMessages(contents) {
  const out = [];
  for (const c of contents || []) {
    if (c.role === "model") {
      if (c._raw && c._raw.provider === "anthropic") { out.push({ role: "assistant", content: c._raw.content }); continue; }
      const blocks = [];
      for (const p of c.parts || []) {
        if (p.functionCall) blocks.push({ type: "tool_use", id: p.functionCall.id || p.functionCall.name, name: p.functionCall.name, input: p.functionCall.args || {} });
        else if (p.text && p.text.trim()) blocks.push({ type: "text", text: p.text });
      }
      if (blocks.length) out.push({ role: "assistant", content: blocks });
    } else {
      const blocks = userBlocks(c.parts);
      if (blocks.length) out.push({ role: "user", content: blocks });
    }
  }
  return out;
}

/** Structured outputs need every object closed (additionalProperties: false) and every property listed as required. */
function strictify(s) {
  if (!s || typeof s !== "object") return s;
  if (Array.isArray(s)) return s.map(strictify);
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "properties") out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, strictify(pv)]));
    else if (k === "items") out.items = strictify(v);
    else if (k === "description" || k === "minItems" || k === "maxItems") out[k] = v;
    else out[k] = v;
  }
  if (out.type === "object" && out.properties) { out.additionalProperties = false; out.required = Object.keys(out.properties); }
  return out;
}

function textOf(content) {
  return (content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

class Claude {
  constructor({ apiKey, model = MODELS[0], client = null }) {
    this.apiKey = apiKey;
    this.model = model;
    this.client = client; // tests pass a fake
    this.name = "Claude";
  }

  get models() { return [this.model]; }

  sdk() {
    if (!this.apiKey) throw new ProviderError("No Anthropic key. Add one in Settings.", { status: 401 });
    if (!this.client || this.client._key !== this.apiKey) {
      this.client = new Anthropic({ apiKey: this.apiKey, baseURL: BASE_URL, maxRetries: 2, timeout: 60000 });
      this.client._key = this.apiKey;
    }
    return this.client;
  }

  /** One request with the settings every call shares; maps SDK errors onto ProviderError. */
  async call(body, { signal, timeoutMs = 60000 } = {}) {
    const betas = [BETA_BINDING];
    const req = {
      model: this.model,
      max_tokens: 16000,
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      ...body,
      output_config: { effort: "low", ...(body.output_config || {}) }, // a desktop agent waits on every reply: keep it quick
    };
    if (HAS_FALLBACK.test(this.model)) { betas.push(BETA_FALLBACK); req.fallbacks = "default"; }
    req.betas = betas;
    try {
      const res = await this.sdk().beta.messages.create(req, { signal, timeout: timeoutMs });
      if (res.stop_reason === "refusal") throw new ProviderError("Claude declined this request.", { status: 200 });
      return res;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (signal && signal.aborted) throw new ProviderError("Stopped.", { status: 0 });
      if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic says this key isn't valid.", { status: 401 });
      if (e instanceof Anthropic.PermissionDeniedError) throw new ProviderError("This Anthropic key can't use " + this.model + ".", { status: 403 });
      if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic's rate limit is reached. Try again in a minute.", { status: 429, retryable: true });
      if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`${this.model}: ${String(e.message).slice(0, 200)}`, { status: 400 });
      if (e instanceof Anthropic.APIConnectionError) throw new ProviderError("Couldn't reach Anthropic: " + (e.message || "network error"), { status: 0, retryable: true });
      if (e instanceof Anthropic.APIError) throw new ProviderError(`${this.model}: ${e.status} ${String(e.message).slice(0, 200)}`, { status: e.status, retryable: e.status >= 500 });
      throw e;
    }
  }

  /** One agent step. Same return shape as Gemini.generate. */
  async generate({ system, contents, tools, signal }) {
    const t0 = Date.now();
    const res = await this.call({
      system,
      messages: toMessages(contents),
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      tool_choice: { type: "auto" }, // forced tool use isn't accepted by these models; the prompt asks for tool calls
    }, { signal });
    const calls = res.content.filter((b) => b.type === "tool_use").map((b) => ({ name: b.name, args: b.input || {}, id: b.id }));
    const text = textOf(res.content);
    const parts = [...calls.map((c) => ({ functionCall: { name: c.name, args: c.args, id: c.id } })), ...(text ? [{ text }] : [])];
    return { calls, text, content: { role: "model", parts, _raw: { provider: "anthropic", content: res.content } }, model: res.model || this.model, ms: Date.now() - t0, usage: res.usage };
  }

  /** JSON matching a schema (planner, schedules). `models` (Gemini names) is ignored. */
  async generateJson({ system, text, schema, signal, timeoutMs = 30000 }) {
    const t0 = Date.now();
    const res = await this.call({
      system,
      messages: [{ role: "user", content: text }],
      output_config: { format: { type: "json_schema", schema: strictify(schema) } },
    }, { signal, timeoutMs: Math.max(timeoutMs, 30000) });
    const raw = textOf(res.content);
    try { return { data: JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")), model: res.model || this.model, ms: Date.now() - t0 }; }
    catch { throw new ProviderError(`${this.model} returned JSON I couldn't read.`, { status: 200, retryable: true }); }
  }

  /** Plain text (writing, questions about an image). parts = Gemini parts. */
  async generateText({ system, parts, signal, timeoutMs = 60000 }) {
    const t0 = Date.now();
    const res = await this.call({ ...(system ? { system } : {}), messages: [{ role: "user", content: userBlocks(parts) }] }, { signal, timeoutMs });
    const out = textOf(res.content);
    if (!out) throw new ProviderError(`${this.model} returned no text.`, { status: 200, retryable: true });
    return { text: out, model: res.model || this.model, ms: Date.now() - t0 };
  }

  /** Is the key good? A free models-list call. */
  static async check(apiKey) {
    try {
      const c = new Anthropic({ apiKey, baseURL: BASE_URL, maxRetries: 1, timeout: 15000 });
      await c.models.list({ limit: 1 });
      return { ok: true, models: MODELS };
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "Anthropic says this key isn't valid." };
      if (e instanceof Anthropic.APIConnectionError) return { ok: false, error: "Couldn't reach Anthropic. Check the internet connection." };
      return { ok: false, error: `Anthropic answered: ${String(e.message || e).slice(0, 160)}` };
    }
  }
}

module.exports = { Claude, MODELS, toMessages, userBlocks, strictify };
