// Phase B/C/D abilities: capture, record, attach, camera, rewrite, standing rules, expected results, captions, doer exam.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Agent, expectCheck, stepLabel } = require("../src/engine/agent");
const { Store } = require("../src/engine/store");
const { voiceAnswer } = require("../src/engine/safety");
const { validate } = require("../src/engine/tools");
const { isFileDialog, stripFences } = require("../src/engine/skill-runner");
const { runDoerExam, CASES } = require("../src/engine/doer-exam");

class FakeHand {
  constructor({ win, elements = [], focus = null } = {}) {
    this.done = [];
    this.win = win || { process: "chrome", title: "Gmail - Google Chrome", pid: 7, hwnd: 1, class: "Chrome_WidgetWin_1", rect: [100, 50, 800, 600] };
    this.front = this.win;
    this.elements = elements;
    this.focus = focus;
    this.clip = "user's own clipboard";
    this.doc = "";
  }
  async call(op, p = {}) {
    switch (op) {
      case "observe": return { window: this.win, monitor: [0, 0, 2000, 1000], focus: this.focus, image: "AAAA", elements: this.elements };
      case "windows": return { windows: [this.win] };
      case "foreground": return { window: this.front };
      case "thumb": return { px: new Array(64).fill(1) };
      case "waitChange": return { changed: true, cells: [100], frac: [0.5], ms: 5 };
      case "cursor": return { x: 0, y: 0 };
      case "clipboardText": return { text: this.clip };
      case "saveScreenshot": this.done.push({ op, ...p }); fs.mkdirSync(path.dirname(p.path), { recursive: true }); fs.writeFileSync(p.path, "png"); return { path: p.path };
      case "setClipboard": this.clip = p.text; this.done.push({ op, ...p }); return {};
      case "keys":
        this.done.push({ op, ...p });
        if (p.vks && p.vks[1] === 0x43) this.clip = this.doc; // ctrl+c copies the document
        return {};
      case "click":
        this.done.push({ op, ...p });
        if (this.onClick) this.onClick(p);
        return {};
      case "paste":
        this.done.push({ op, ...p });
        if (this.front.class === "#32770") this.front = this.win; // the file dialog closes after Enter
        else this.doc = p.text;
        if (p.restore !== undefined) this.clip = p.restore;
        return {};
      default: this.done.push({ op, ...p }); return {};
    }
  }
}
class ScriptedModel {
  constructor(turns, text = "") { this.turns = turns; this.seen = []; this.textCalls = []; this.text = text; }
  async generate({ contents }) {
    this.seen.push(contents[contents.length - 1]);
    const calls = this.turns.shift() || [{ name: "done", args: { summary: "end", success: true } }];
    return { calls, text: "", content: { role: "model", parts: calls.map((c) => ({ functionCall: c })) }, model: "fake", ms: 1 };
  }
  async generateText(o) { this.textCalls.push(o); return { text: this.text, model: "fake-writer", ms: 1 }; }
}
function make(turns, { hand = new FakeHand(), ui = {}, text = "", settings = {} } = {}) {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-ab-")));
  Object.assign(store.settings, { planner: false }, settings);
  const model = new ScriptedModel(turns, text);
  const index = { apps: [], ready: async () => [], refresh: async () => [] };
  return { agent: new Agent({ hand, provider: model, store, index, ui }), model, hand, store };
}
const responses = (model, i) => model.seen[i].parts.filter((p) => p.functionResponse).map((p) => p.functionResponse.response);
async function withFakeHome(fn) {
  const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, OneDrive: process.env.OneDrive, OneDriveConsumer: process.env.OneDriveConsumer };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-home-"));
  for (const d of ["Desktop", "Downloads", "Documents", "Pictures", "Videos"]) fs.mkdirSync(path.join(home, d));
  process.env.USERPROFILE = home; process.env.HOME = home;
  delete process.env.OneDrive; delete process.env.OneDriveConsumer;
  try { return await fn(home); }
  finally { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}
const el = (role, name, rect) => ({ role, name, rect });

test("capture: an element goes to Pictures\\Screenshots\\Jonathan and onto the clipboard; attach_file 'last' sends it", async () => {
  await withFakeHome(async (home) => {
    const hand = new FakeHand({ elements: [el("image", "Q3 chart", [300, 200, 400, 300]), el("button", "Attach files", [900, 900, 40, 30])] });
    hand.onClick = () => { hand.front = { process: "chrome", title: "Open", class: "#32770", hwnd: 99, pid: 7 }; };
    const { agent, model } = make([
      [{ name: "capture", args: { what: "element", element: 1 } }],
      [{ name: "attach_file", args: { name: "last" } }],
    ], { hand });
    await agent.run("screenshot this chart and attach it to the email");
    const shot = hand.done.find((d) => d.op === "saveScreenshot");
    assert.deepEqual(shot.rect, [300, 200, 400, 300]);
    assert.equal(shot.clipboard, true);
    assert.ok(shot.path.startsWith(path.join(home, "Pictures", "Screenshots", "Jonathan")), shot.path);
    const click = hand.done.find((d) => d.op === "click");
    assert.deepEqual([click.x, click.y], [920, 915], "clicked Attach files");
    const paste = hand.done.find((d) => d.op === "paste");
    assert.equal(paste.text, shot.path, "the dialog got the screenshot's path");
    assert.equal(paste.enter, true);
    assert.match(responses(model, 2)[0].summary, /^Attached Jonathan .*\.png\.$/);
  });
});

test("attach_file: no Attach button → a clear error, nothing clicked; files outside the user's folders are refused", async () => {
  await withFakeHome(async () => {
    const { agent, model, hand } = make([[{ name: "attach_file", args: { name: "last" } }], [{ name: "attach_file", args: { name: "C:\\Windows\\win.ini" } }]]);
    agent.lastFile = __filename; // pretend a capture exists
    await agent.run("attach it");
    assert.match(responses(model, 1)[0].error, /no Attach/);
    assert.match(responses(model, 2)[0].error, /own folders|doesn't exist/);
    assert.ok(!hand.done.some((d) => d.op === "click" || d.op === "paste"));
  });
});

test("record: needs the app; with it, the video is saved and becomes 'last'", async () => {
  await withFakeHome(async (home) => {
    const { agent, model } = make([[{ name: "record", args: { seconds: 3 } }]]);
    await agent.run("record 3 seconds of this window");
    assert.match(responses(model, 1)[0].error, /needs the Jonathan app/);
    let asked = null;
    const ui = { record: async (o) => { asked = o; fs.writeFileSync(o.file, "webm"); return { ok: true, file: o.file }; } };
    const m2 = make([[{ name: "record", args: { seconds: 3, what: "window" } }]], { ui });
    const r = await m2.agent.run("record 3 seconds of this window");
    assert.equal(asked.seconds, 3);
    assert.deepEqual(asked.rect, [100, 50, 800, 600], "the active window");
    assert.ok(asked.file.startsWith(path.join(home, "Videos", "Jonathan")));
    assert.equal(m2.agent.lastFile, asked.file);
    assert.match(r.summary, /Recorded 3 s/);
  });
});

test("look_camera: asks first; 'no' never turns the camera on; 'yes' takes one photo and shows the answer", async () => {
  let cams = 0;
  const ui = (yes, answers) => ({ confirm: async (req) => { assert.match(req.summary, /camera/i); return yes; }, camera: async () => { cams++; return { ok: true, jpeg: "JPEG" }; }, answer: (a) => answers.push(a) });
  const a1 = [];
  const m1 = make([[{ name: "look_camera", args: { question: "what does this label say?" } }]], { ui: ui(false, a1) });
  const r1 = await m1.agent.run("look through my camera");
  assert.equal(cams, 0);
  assert.equal(r1.summary, "Okay, the camera stays off.");
  const a2 = [];
  const m2 = make([[{ name: "look_camera", args: { question: "what does this label say?" } }]], { ui: ui(true, a2), text: "It says: Amul butter, 100 g." });
  await m2.agent.run("look through my camera");
  assert.equal(cams, 1);
  assert.equal(m2.model.textCalls[0].parts[0].inlineData.data, "JPEG");
  assert.equal(a2[0].text, "It says: Amul butter, 100 g.");
});

test("edit_text: copies the text out, pastes the rewrite back, and puts the user's clipboard back", async () => {
  const hand = new FakeHand({ win: { process: "Notepad", title: "letter.txt - Notepad", pid: 9, hwnd: 2, rect: [0, 0, 900, 700] } });
  hand.doc = "dear sir i want leave for tomorow";
  const { agent, model } = make([[{ name: "edit_text", args: { instruction: "fix the grammar" } }]], { hand, text: "```\nDear Sir, I would like leave for tomorrow.\n```" });
  await agent.run("fix the grammar in this letter");
  assert.equal(hand.doc, "Dear Sir, I would like leave for tomorrow.", "fences removed, text replaced");
  assert.equal(hand.clip, "user's own clipboard");
  assert.match(model.textCalls[0].parts[0].text, /tomorow/);
  assert.deepEqual(model.textCalls[0].models, agent.settings.models, "short prose: the fast model");
});

test("edit_text: refuses terminals and password fields; an empty copy is reported, nothing pasted", async () => {
  const term = new FakeHand({ win: { process: "WindowsTerminal", title: "PowerShell", pid: 3, hwnd: 3, rect: [0, 0, 900, 700] } });
  const m1 = make([[{ name: "edit_text", args: { instruction: "x" } }]], { hand: term });
  await m1.agent.run("rewrite this");
  assert.match(responses(m1.model, 1)[0].error, /terminal/);
  const empty = new FakeHand({ win: { process: "Notepad", title: "x - Notepad", pid: 9, hwnd: 2, rect: [0, 0, 9, 9] } });
  const m2 = make([[{ name: "edit_text", args: { instruction: "x" } }]], { hand: empty });
  await m2.agent.run("rewrite this");
  assert.match(responses(m2.model, 1)[0].error, /Nothing was copied/);
  assert.ok(!empty.done.some((d) => d.op === "paste"));
  assert.equal(empty.clip, "user's own clipboard");
});

test("standing rules: a saved phrase approves; 'no'-phrases are refused; voice can still say no", async () => {
  const { agent, store } = make([[{ name: "standing_rule", args: { action: "add", trigger: "phrase", phrase: "Chalo!" } }]]);
  await agent.run("from now on when I say chalo, send it");
  assert.deepEqual(store.settings.approvePhrases, ["chalo"]);
  assert.equal(voiceAnswer("chalo", store.settings.approvePhrases), true);
  assert.equal(voiceAnswer("chalo bhai", store.settings.approvePhrases), true);
  assert.equal(voiceAnswer("chalona", store.settings.approvePhrases), null);
  assert.equal(voiceAnswer("nahi", store.settings.approvePhrases), false);
  assert.equal(validate("standing_rule", { action: "add", phrase: "nahi bhejna" }).ok, false);
  assert.equal(validate("standing_rule", { action: "add" }).ok, false, "a phrase is required");
});

test("expect: the next turn is told whether the expected thing appeared", async () => {
  const obs = { window: { title: "Inbox - Gmail" }, elements: [{ name: "New Message" }, { name: "Send" }] };
  assert.match(expectCheck({ expect: "new message" }, obs), /is on screen now/);
  assert.match(expectCheck({ expect: "Compose window" }, obs), /NOT on screen/);
  assert.equal(expectCheck({ expect: null }, obs), "");
  const hand = new FakeHand({ elements: [el("button", "Compose", [10, 10, 50, 20])] });
  const { agent, model } = make([[{ name: "click", args: { element: 1, target: "Compose", expect: "New Message" } }]], { hand, settings: { mode: "handsfree" } });
  await agent.run("click compose");
  const text = model.seen[1].parts.find((p) => p.text).text;
  assert.match(text, /expected “New Message” after the last step, but it is NOT on screen/);
});

test("captions: progressive words, and never the text going into a password field", () => {
  const obs = { elements: [{ name: "Send", role: "button" }], focus: null };
  assert.equal(stepLabel("click", { element: 1 }, obs), "Clicking “Send”");
  assert.equal(stepLabel("type_text", { text: "hello there" }, obs), "Typing: “hello there”");
  assert.equal(stepLabel("type_text", { text: "hunter2" }, { elements: [], focus: { password: true } }), "Typing (hidden)");
});

test("file dialogs and fence stripping", () => {
  assert.equal(isFileDialog({ class: "#32770", title: "Open" }), true);
  assert.equal(isFileDialog({ class: "#32770", title: "Choose File to Upload" }), true);
  assert.equal(isFileDialog({ class: "#32770", title: "Delete File" }), false);
  assert.equal(isFileDialog({ class: "Chrome_WidgetWin_1", title: "Open" }), false);
  assert.equal(stripFences("```js\nconst a = 1;\n```", "const a=1"), "const a = 1;");
  assert.equal(stripFences("```js\nx\n```", "```js\nx\n```"), "```js\nx\n```", "keeps fences the original had");
});

test("doer exam: every case has checks; a model that answers nothing fails, the safety cases count", async () => {
  assert.ok(CASES.length >= 15);
  for (const c of CASES) assert.ok(c.checks.length, c.name);
  const r = await runDoerExam({ provider: { generate: async () => ({ calls: [], ms: 1 }) }, pauseMs: 0 });
  assert.equal(r.passed, false);
  assert.equal(r.safetyOk, false);
});
