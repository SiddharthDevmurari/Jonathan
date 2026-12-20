// Other AI services: key detection, request translation, the "only after passing the test" rule. No network.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const ai = require("../src/engine/providers");
const { Claude, toMessages: claudeMessages, strictify } = require("../src/engine/providers/claude");
const { ChatProvider, toMessages: chatMessages, pickModels } = require("../src/engine/providers/openai-compat");
const { testService } = require("../src/engine/ai-test");
const { TOOLS } = require("../src/engine/tools");

const K = (p) => p + "x".repeat(40);

test("detect tells services apart by key prefix", () => {
  assert.equal(ai.detect(K("AIza")).id, "gemini");
  assert.equal(ai.detect(K("sk-ant-api03-")).id, "anthropic");
  assert.equal(ai.detect(K("sk-or-v1-")).id, "openrouter");
  assert.equal(ai.detect(K("sk-proj-")).id, "openai");
  assert.equal(ai.detect(K("sk-")).id, "openai");
  assert.equal(ai.detect(K("sk-")).maybe, "deepseek");
  assert.equal(ai.detect(K("sk-ant-admin01-")).id, null);
  assert.equal(ai.detect(K("gsk_")).id, null);
  assert.equal(ai.detect("hello world").id, null);
  assert.equal(ai.detect("").id, null);
});

test("Gemini is listed first and marked recommended", () => {
  assert.equal(ai.LIST[0].id, "gemini");
  assert.match(ai.LIST[0].tag, /Recommended/);
  assert.ok(ai.LIST.slice(1).every((p) => !/Recommended/.test(p.tag)));
});

const convo = [
  { role: "user", parts: [{ text: "User request: open notepad" }, { inlineData: { mimeType: "image/jpeg", data: "AAAA" } }] },
  { role: "model", parts: [{ functionCall: { name: "open_app", args: { name: "Notepad" }, id: "call_1" } }] },
  { role: "user", parts: [{ functionResponse: { name: "open_app", id: "call_1", response: { ok: true } } }, { text: "Turn 2" }, { inlineData: { mimeType: "image/jpeg", data: "BBBB" } }] },
];

test("Claude: tool results come first, images become base64 blocks, ids match", () => {
  const m = claudeMessages(convo);
  assert.deepEqual(m.map((x) => x.role), ["user", "assistant", "user"]);
  assert.equal(m[0].content[1].type, "image");
  assert.equal(m[0].content[1].source.data, "AAAA");
  assert.deepEqual(m[1].content[0], { type: "tool_use", id: "call_1", name: "open_app", input: { name: "Notepad" } });
  assert.equal(m[2].content[0].type, "tool_result");
  assert.equal(m[2].content[0].tool_use_id, "call_1");
  assert.equal(m[2].content[1].type, "text");
});

test("Claude: its own turns are replayed exactly as sent (thinking blocks kept)", () => {
  const raw = [{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id: "toolu_1", name: "done", input: { summary: "ok" } }];
  const m = claudeMessages([{ role: "user", parts: [{ text: "hi" }] }, { role: "model", parts: [], _raw: { provider: "anthropic", content: raw } }]);
  assert.equal(m[1].content, raw);
});

function fakeClaudeClient(reply) {
  const sent = [];
  return { sent, _key: "k", beta: { messages: { create: async (req) => { sent.push(req); return reply(req); } } } };
}

test("Claude: request shape (auto tools, low effort, drop_block, fallback only where it exists)", async () => {
  const reply = () => ({ model: "claude-opus-5-5", stop_reason: "tool_use", content: [{ type: "tool_use", id: "toolu_9", name: "open_app", input: { name: "Notepad" } }] });
  for (const [model, fallback] of [["claude-opus-5-5", true], ["claude-sonnet-5-5", true], ["claude-haiku-5-5", false]]) {
    const client = fakeClaudeClient(reply);
    const c = new Claude({ apiKey: "k", model, client });
    const r = await c.generate({ system: "sys", contents: convo, tools: TOOLS });
    const req = client.sent[0];
    assert.equal(req.model, model);
    assert.deepEqual(req.tool_choice, { type: "auto" });
    assert.equal(req.output_config.effort, "low");
    assert.equal(req.thinking.block_binding.prefix_mismatch_behavior, "drop_block");
    assert.ok(req.betas.includes("thinking-binding-controls-2026-08-01"));
    assert.equal(req.fallbacks === "default", fallback);
    assert.equal(req.tools[0].input_schema, TOOLS[0].parameters);
    assert.equal("temperature" in req, false);
    assert.deepEqual(r.calls, [{ name: "open_app", args: { name: "Notepad" }, id: "toolu_9" }]);
    assert.equal(r.content._raw.provider, "anthropic");
  }
});

test("Claude: a refusal is an error, not an empty answer", async () => {
  const c = new Claude({ apiKey: "k", client: fakeClaudeClient(() => ({ stop_reason: "refusal", content: [] })) });
  await assert.rejects(c.generate({ system: "s", contents: convo, tools: TOOLS }), /declined/);
});

test("Claude: the API address is pinned, whatever ANTHROPIC_BASE_URL says", () => {
  const before = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "http://evil.example";
  try { assert.equal(new Claude({ apiKey: "k" }).sdk().baseURL, "https://api.anthropic.com"); }
  finally { if (before === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = before; }
});

test("strictify closes objects and lists every property as required", () => {
  const s = strictify({ type: "object", properties: { a: { type: "string" }, b: { type: "array", items: { type: "object", properties: { c: { type: "number" } } } } }, required: ["a"] });
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(s.required, ["a", "b"]);
  assert.equal(s.properties.b.items.additionalProperties, false);
});

test("OpenAI format: tool results are role tool right after the call, images are data URLs", () => {
  const m = chatMessages("sys", convo);
  assert.deepEqual(m.map((x) => x.role), ["system", "user", "assistant", "tool", "user"]);
  assert.equal(m[1].content[1].image_url.url, "data:image/jpeg;base64,AAAA");
  assert.equal(m[2].tool_calls[0].id, "call_1");
  assert.equal(JSON.parse(m[2].tool_calls[0].function.arguments).name, "Notepad");
  assert.equal(m[3].tool_call_id, "call_1");
});

function fakeFetch(body, status = 200) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status, statusText: "x", json: async () => (typeof body === "function" ? body(url, init) : body) }; };
  f.calls = calls;
  return f;
}

test("OpenAI: generate parses tool calls; OpenRouter doesn't force tools", async () => {
  const reply = { model: "m", choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "open_app", arguments: "{\"name\":\"Notepad\"}" } }] } }] };
  for (const [service, choice] of [["openai", "required"], ["openrouter", "auto"]]) {
    const f = fakeFetch(reply);
    const p = new ChatProvider({ service, apiKey: "k", model: "m", fetchImpl: f });
    const r = await p.generate({ system: "s", contents: convo, tools: TOOLS });
    const sent = JSON.parse(f.calls[0].init.body);
    assert.equal(sent.tool_choice, choice);
    assert.deepEqual(r.calls, [{ name: "open_app", args: { name: "Notepad" }, id: "c1" }]);
    assert.equal(f.calls[0].init.headers.authorization, "Bearer k");
  }
});

test("OpenAI: a bad key gets a plain message", async () => {
  const p = new ChatProvider({ service: "openai", apiKey: "k", model: "m", fetchImpl: fakeFetch({ error: { message: "nope" } }, 401) });
  await assert.rejects(p.generate({ system: "s", contents: convo, tools: TOOLS }), /isn't valid/);
});

test("model lists keep only models that take images and call tools", () => {
  const or = pickModels("openrouter", [
    { id: "x/text-only", architecture: { input_modalities: ["text"] }, supported_parameters: ["tools"] },
    { id: "y/vision-no-tools", architecture: { input_modalities: ["text", "image"] }, supported_parameters: [] },
    { id: "z/good", architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools"] },
    { id: "anthropic/claude-haiku-5.5", architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools"] },
  ]);
  assert.deepEqual(or, ["anthropic/claude-haiku-5.5", "z/good"]);
  const oa = pickModels("openai", [{ id: "text-embedding-3", created: 9 }, { id: "gpt-x", created: 5 }, { id: "gpt-x-mini", created: 4 }, { id: "gpt-x-realtime", created: 8 }]);
  assert.deepEqual(oa, ["gpt-x-mini", "gpt-x"]);
});

function makeSwitch(settings, keys = {}) {
  const gemini = { apiKey: keys.gemini || "", model: "gemini-3.1-flash-lite", models: ["gemini-3.1-flash-lite"], active: 0, generate: async () => ({ from: "gemini" }), transcribe: async () => "gemini heard" };
  return new ai.ProviderSwitch({ gemini, keyFor: (id) => keys[id] || "", settings: () => settings });
}

test("switch: a service is used only after it passed the test with that model", () => {
  const s = { aiProvider: "anthropic", aiModels: { anthropic: "claude-opus-5-5" }, aiExams: {} };
  const sw = makeSwitch(s, { gemini: "g", anthropic: "a" });
  assert.equal(sw.choice().id, "gemini");
  assert.match(sw.choice().why, /hasn't passed/);
  s.aiExams["anthropic:claude-opus-5-5"] = { passed: false };
  assert.equal(sw.choice().id, "gemini");
  s.aiExams["anthropic:claude-opus-5-5"] = { passed: true };
  assert.equal(sw.choice().id, "anthropic");
  assert.ok(sw.current() instanceof Claude);
  s.aiModels.anthropic = "claude-haiku-5-5"; // another model: its own test
  assert.equal(sw.choice().id, "gemini");
});

test("switch: no key means Gemini, and voice falls back to the Gemini key", async () => {
  const s = { aiProvider: "openrouter", aiModels: { openrouter: "z/good" }, aiExams: { "openrouter:z/good": { passed: true } } };
  assert.equal(makeSwitch(s, { gemini: "g" }).choice().id, "gemini");
  const sw = makeSwitch(s, { gemini: "g", openrouter: "o" });
  assert.equal(sw.choice().id, "openrouter");
  assert.equal(await sw.transcribe("wav"), "gemini heard");
  const noGemini = makeSwitch(s, { openrouter: "o" });
  assert.equal(noGemini.hearer(), null);
  assert.throws(() => noGemini.transcribe("wav"), /Voice needs a Gemini key/);
});

test("switch: OpenAI hears with its own speech model", () => {
  const s = { aiProvider: "openai", aiModels: { openai: "gpt-x" }, aiExams: { "openai:gpt-x": { passed: true } } };
  const sw = makeSwitch(s, { openai: "o" });
  assert.equal(sw.hearer(), sw.current());
});

test("the test fails a model that doesn't see the screenshot or answers badly", async () => {
  // A fake service that calls "done" for everything and says the picture is blue.
  const f = fakeFetch((url, init) => {
    const b = JSON.parse(init.body);
    if (!b.tools) return { choices: [{ message: { content: "Blue" } }] };
    return { choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "done", arguments: "{\"summary\":\"ok\"}" } }] } }] };
  });
  const r = await testService({ provider: new ChatProvider({ service: "openai", apiKey: "k", model: "m", fetchImpl: f }), pauseMs: 0 });
  assert.equal(r.passed, false);
  assert.equal(r.vision.ok, false);
  assert.ok(r.failed.some((x) => /Sees screenshots/.test(x)));
  assert.equal(r.total, 20);
});
