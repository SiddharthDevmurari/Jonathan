"use strict";
// The agent loop with a fake screen, fake input and a scripted model: no network, nothing clicked.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { Agent } = require("../src/engine/agent");
const { Store } = require("../src/engine/store");

class FakeHand {
  constructor(win = { process: "notepad", title: "Untitled - Notepad", pid: 7, hwnd: 1, rect: [0, 0, 1000, 800] }) {
    this.win = win;
    this.done = [];
    this.n = 0;
    this.focus = { role: "edit", name: "Text editor" };
  }
  async call(op, p = {}) {
    switch (op) {
      case "observe":
        return {
          window: this.win, monitor: [0, 0, 2000, 1000], focus: this.focus, image: "AAAA",
          elements: [
            { role: "edit", name: "Text editor", rect: [100, 100, 800, 600] },
            { role: "button", name: "Send", rect: [1800, 900, 60, 30] },
          ],
        };
      case "windows": return { windows: [this.win] };
      case "thumb": this.n++; return { px: new Array(p.n * p.n || 64).fill(this.n * 10) }; // always "changed"
      case "cursor": return { x: 0, y: 0 };
      case "pointInfo": return { name: "Text editor", pid: 7 };
      default: this.done.push({ op, ...p }); return {};
    }
  }
}

class ScriptedModel {
  constructor(turns) { this.turns = turns; this.seen = []; }
  async generate({ contents }) {
    this.seen.push(contents[contents.length - 1]);
    const calls = this.turns.shift() || [{ name: "done", args: { summary: "end", success: true } }];
    return { calls, text: "", content: { role: "model", parts: calls.map((c) => ({ functionCall: c })) }, model: "fake", ms: 1 };
  }
}

function make(turns, { ui = {}, settings = {}, hand = new FakeHand() } = {}) {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-test-")));
  Object.assign(store.settings, settings);
  const model = new ScriptedModel(turns);
  const index = { apps: [], ready: async () => [], refresh: async () => [] };
  const agent = new Agent({ hand, provider: model, store, index, ui });
  return { agent, model, hand, store };
}
const responses = (model, i) => model.seen[i].parts.filter((p) => p.functionResponse).map((p) => p.functionResponse.response);

test("a bad tool call is fed back to the model, and the task continues", async () => {
  const { agent, model } = make([
    [{ name: "click", args: { element: 99, target: "nothing" } }],
    [{ name: "type_text", args: { text: "hi", element: 1 } }],
    [{ name: "done", args: { summary: "Typed it.", success: true } }],
  ]);
  const r = await agent.run("write hi in this note");
  assert.equal(r.ok, true);
  assert.equal(r.summary, "Typed it.");
  assert.match(responses(model, 1)[0].error, /does not exist/);
  assert.equal(responses(model, 2)[0].ok, true);
});

test("the user saying no stops a send", async () => {
  let asked = null;
  const hand = new FakeHand({ process: "chrome", title: "WhatsApp - Google Chrome", pid: 7, hwnd: 1 });
  const { agent, model } = make(
    [[{ name: "type_text", args: { text: "hi", element: 1, press_enter: true, effect: "send" } }], [{ name: "done", args: { summary: "Not sent.", success: false } }]],
    { hand, ui: { confirm: async (req) => { asked = req; return false; } } },
  );
  const r = await agent.run("send hi");
  assert.equal(asked.kind, "send");
  assert.match(asked.summary, /“hi”/);
  assert.equal(responses(model, 1)[0].declined, true);
  assert.equal(hand.done.filter((d) => d.op === "type").length, 0, "nothing typed");
  assert.equal(r.ok, false);
});

test("hands-free still asks before sending", async () => {
  let asked = 0;
  const hand = new FakeHand({ process: "whatsapp", title: "WhatsApp", pid: 7, hwnd: 1 });
  const { agent } = make([[{ name: "press_keys", args: { keys: "enter" } }]], { hand, settings: { mode: "handsfree" }, ui: { confirm: async () => { asked++; return true; } } });
  await agent.run("send it");
  assert.equal(asked, 1);
  assert.equal(hand.done.filter((d) => d.op === "keys").length, 1);
});

test("passwords are never typed", async () => {
  const hand = new FakeHand();
  hand.focus = { role: "edit", name: "Password", password: true };
  const { agent, model } = make([[{ name: "type_text", args: { text: "hunter2" } }]], { hand });
  await agent.run("log me in");
  assert.equal(responses(model, 1)[0].blocked, true);
  assert.equal(hand.done.filter((d) => d.op === "type").length, 0);
});

test("the same action a third time is blocked", async () => {
  const same = [{ name: "press_keys", args: { keys: "ctrl+l" } }];
  const { agent, model, hand } = make([same, same, same]);
  await agent.run("loop please");
  assert.equal(hand.done.filter((d) => d.op === "keys").length, 2);
  assert.match(responses(model, 3)[0].error, /twice/);
});

test("instant commands run without calling the model", async () => {
  const { agent, model, hand } = make([]);
  const r = await agent.run("volume badhao");
  assert.equal(r.ok, true);
  assert.equal(model.seen.length, 0);
  assert.deepEqual(hand.done.find((d) => d.op === "keys").vks, [0xaf]);
});

test("practice mode never sends input", async () => {
  const { agent, hand } = make([[{ name: "click", args: { element: 2, target: "Send" } }, { name: "type_text", args: { text: "x", element: 1 } }]], { settings: { dryRun: true } });
  await agent.run("do things");
  assert.deepEqual(hand.done.filter((d) => ["click", "type", "keys", "scroll", "launch"].includes(d.op)), []);
});

test("Esc / cancel stops the task", async () => {
  const { agent } = make([[{ name: "wait", args: { seconds: 5 } }]]);
  const p = agent.run("wait a bit");
  setTimeout(() => agent.cancel("Stopped. (Esc)"), 150);
  const r = await p;
  assert.equal(r.ok, false);
  assert.match(r.summary, /Stopped/);
});

test("ask_user waits for the answer and passes it to the model", async () => {
  const { agent, model } = make([[{ name: "ask_user", args: { question: "Which Rahul?" } }], [{ name: "done", args: { summary: "ok", success: true } }]], {
    ui: { ask: () => null },
  });
  const p = agent.run("message rahul");
  setTimeout(() => agent.run("Rahul Sharma"), 100);
  await p;
  assert.equal(responses(model, 1)[0].answer, "Rahul Sharma");
});

test("only the newest screenshot is sent", async () => {
  const { agent, model } = make([[{ name: "press_keys", args: { keys: "f5" } }], [{ name: "press_keys", args: { keys: "f6" } }]]);
  await agent.run("refresh twice");
  const last = model.seen[model.seen.length - 1];
  assert.ok(last.parts.some((p) => p.inlineData));
});
