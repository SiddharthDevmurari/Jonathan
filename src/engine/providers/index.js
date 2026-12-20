// Which AI services Jonathan can use, how to tell them apart by key, and the switch the agent talks to.
// Rule: a service other than Gemini is used only after it passes Jonathan's test (the doer exam plus a screenshot
// check) with the user's key and chosen model. Gemini stays the recommended default: free, fastest, most tested.
"use strict";

const { Gemini, ProviderError } = require("./gemini");
const { Claude, MODELS: CLAUDE_MODELS } = require("./claude");
const { ChatProvider } = require("./openai-compat");

const LIST = [
  { id: "gemini", name: "Google Gemini", tag: "Recommended · free", note: "Free, fastest, and the one Jonathan is tuned and tested on. Voice included.", url: "https://aistudio.google.com/apikey", voice: true },
  { id: "anthropic", name: "Anthropic Claude", tag: "Paid", note: "Sees screenshots and uses tools well. No voice of its own: voice uses your Gemini key if you have one.", url: "https://console.anthropic.com/settings/keys", voice: false },
  { id: "openai", name: "OpenAI", tag: "Paid", note: "Voice through OpenAI's own speech model.", url: "https://platform.openai.com/api-keys", voice: true },
  { id: "openrouter", name: "OpenRouter", tag: "Paid", note: "Many models behind one key; only ones that see images and use tools are listed. Voice uses your Gemini key.", url: "https://openrouter.ai/keys", voice: false },
];
const IDS = new Set(LIST.map((p) => p.id));

/**
 * Tell the service from the key's prefix.
 * @returns {{id:string|null, error?:string}}
 */
function detect(key) {
  const k = String(key || "").trim();
  if (!k) return { id: null, error: "Paste a key first." };
  if (/\s/.test(k) || k.length < 20 || k.length > 300) return { id: null, error: "That doesn't look like an API key." };
  if (/^AIza[\w-]{20,}$/.test(k) || /^AQ\.[\w.-]{20,}$/.test(k)) return { id: "gemini" };
  if (/^sk-ant-admin/.test(k)) return { id: null, error: "That's an Anthropic admin key. Make a normal API key instead." };
  if (/^sk-ant-[\w-]{20,}$/.test(k)) return { id: "anthropic" };
  if (/^sk-or-[\w-]{20,}$/.test(k)) return { id: "openrouter" };
  if (/^sk-(proj|svcacct|admin)-[\w-]{20,}$/.test(k)) return { id: "openai" };
  if (/^sk-[\w-]{20,}$/.test(k)) return { id: "openai", maybe: "deepseek" };
  if (/^(gsk_|xai-|vck_|sk-tr-)/.test(k)) return { id: null, error: "Jonathan can't use this service yet: it needs one that sees screenshots and passed Jonathan's test." };
  return { id: null, error: "I don't recognise this key. Jonathan works with Gemini (AIza…), Claude (sk-ant-…), OpenAI (sk-…) and OpenRouter (sk-or-…) keys." };
}

/** Check a key with a free call. Returns { ok, error?, models? }. */
async function checkKey(id, key) {
  if (id === "gemini") {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": key } });
      if (r.ok) return { ok: true };
      return { ok: false, error: r.status === 400 || r.status === 403 ? "Google says this key isn't valid." : `Google answered ${r.status}.` };
    } catch { return { ok: false, error: "Couldn't reach Google. Check the internet connection." }; }
  }
  if (id === "anthropic") return Claude.check(key);
  if (id === "openai" || id === "openrouter") {
    const r = await ChatProvider.check(id, key);
    if (!r.ok && id === "openai" && /isn't valid/.test(r.error || "") && detect(key).maybe === "deepseek")
      r.error += " If it's a DeepSeek key: DeepSeek can't see screenshots, so Jonathan can't use it.";
    if (r.ok && !r.models.length) return { ok: false, error: `${id === "openai" ? "OpenAI" : "OpenRouter"} lists no model on this key that sees images and uses tools.` };
    return r;
  }
  return { ok: false, error: "Unknown service." };
}

/** Build the adapter for a service. */
function create(id, { apiKey, model }) {
  if (id === "anthropic") return new Claude({ apiKey, model: model || CLAUDE_MODELS[0] });
  if (id === "openai" || id === "openrouter") return new ChatProvider({ service: id, apiKey, model });
  throw new Error("No adapter for " + id);
}

const examKey = (id, model) => `${id}:${model}`;

/**
 * What the agent holds as its provider. Every call goes to the service in use; Gemini is the fallback and does
 * voice for services without it. `apiKey`, `models`, `active` keep the old Gemini-only callers working.
 */
class ProviderSwitch {
  constructor({ gemini, keyFor, settings }) {
    this.gemini = gemini;       // Gemini instance (always there; may have no key)
    this.keyFor = keyFor;       // (id) => key string
    this.settings = settings;   // () => store.settings
    this.cache = new Map();
  }

  get apiKey() { return this.gemini.apiKey; }
  set apiKey(k) { this.gemini.apiKey = k; }
  get models() { return this.gemini.models; }
  set models(m) { this.gemini.models = m; }
  get active() { return this.gemini.active; }
  set active(i) { this.gemini.active = i; }

  /** The service in use: the chosen one if its key is there and it passed the test, else Gemini. */
  choice() {
    const s = this.settings();
    const id = s.aiProvider || "gemini";
    if (id === "gemini") return { id: "gemini", model: this.gemini.model, ok: true };
    const model = (s.aiModels || {})[id] || (id === "anthropic" ? CLAUDE_MODELS[0] : "");
    const exam = (s.aiExams || {})[examKey(id, model)];
    const key = this.keyFor(id);
    if (!key) return { id: "gemini", model: this.gemini.model, ok: false, why: `No ${byId(id).name} key, so I'm using Gemini.` };
    if (!exam || !exam.passed) return { id: "gemini", model: this.gemini.model, ok: false, why: `${byId(id).name} hasn't passed the test yet, so I'm using Gemini.` };
    return { id, model, ok: true, key };
  }

  current() {
    const c = this.choice();
    if (c.id === "gemini") return this.gemini;
    const k = examKey(c.id, c.model);
    let p = this.cache.get(k);
    if (!p) { p = create(c.id, { apiKey: c.key, model: c.model }); this.cache.set(k, p); }
    p.apiKey = c.key;
    return p;
  }

  get name() { const c = this.choice(); return c.id === "gemini" ? "Google Gemini" : byId(c.id).name; }

  generate(o) { return this.current().generate(o); }
  generateJson(o) { return this.current().generateJson(o); }
  generateText(o) { return this.current().generateText(o); }

  /** Who will turn speech into text, or null. */
  hearer() {
    const p = this.current();
    if (p === this.gemini) return this.gemini.apiKey ? this.gemini : null;
    if (p.canHear && p.apiKey) return p;
    return this.gemini.apiKey ? this.gemini : null;
  }
  transcribe(wav, o) {
    const h = this.hearer();
    if (!h) throw new ProviderError(`Voice needs a Gemini key${this.choice().id === "openai" ? " or an OpenAI key" : ""}. ${this.name} can't hear.`, { status: 400 });
    return h.transcribe(wav, o);
  }
}

function byId(id) { return LIST.find((p) => p.id === id) || { id, name: id }; }

module.exports = { LIST, IDS, detect, checkKey, create, examKey, byId, ProviderSwitch, Gemini, CLAUDE_MODELS };
