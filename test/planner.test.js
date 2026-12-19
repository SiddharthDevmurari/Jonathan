"use strict";
// Planner + doer, files, tabs and the "right person?" check before sending. Offline: fake screen, fake models.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { Agent, pickChoice, tabScore, siteKeyword, planText } = require("../src/engine/agent");
const { Store } = require("../src/engine/store");
const files = require("../src/engine/files");
const instant = require("../src/engine/instant");

const WA = { process: "chrome", title: "(8) WhatsApp - Google Chrome", pid: 7, hwnd: 42, rect: [0, 0, 2000, 1000] };

class FakeHand {
  constructor({ win = WA, tabs = [{ process: "chrome", hwnd: 42, minimized: true, title: WA.title, tabs: ["Udemy course", "(8) WhatsApp"] }] } = {}) {
    this.win = win; this.tabs = tabs; this.done = []; this.n = 0;
  }
  async call(op, p = {}) {
    switch (op) {
      case "observe":
        return {
          window: this.win, monitor: [0, 0, 2000, 1000], focus: { role: "edit", name: "Type a message" }, image: "AAAA",
          elements: [{ role: "edit", name: "Search or start new chat", rect: [100, 100, 400, 40] }, { role: "edit", name: "Type a message", rect: [600, 900, 1200, 40] }],
        };
      case "windows": return { windows: [this.win] };
      case "foreground": return { window: this.win };
      case "tabs": return { browsers: this.tabs };
      case "thumb": this.n++; return { px: new Array(p.n * p.n || 64).fill(this.n * 10) };
      case "cursor": return { x: 0, y: 0 };
      case "pointInfo": return { name: "Type a message", pid: 7 };
      case "selectTab": this.done.push({ op, ...p }); return { result: "selected", window: this.win };
      default: this.done.push({ op, ...p }); return {};
    }
  }
}

class Models {
  constructor(turns, plan) { this.turns = turns; this.plan = plan; this.seen = []; this.planned = null; }
  async generate({ contents }) {
    this.seen.push(contents[contents.length - 1]);
    const calls = this.turns.shift() || [{ name: "done", args: { summary: "end", success: true } }];
    return { calls, text: "", content: { role: "model", parts: calls.map((c) => ({ functionCall: c })) }, model: "doer", ms: 1 };
  }
  async generateJson({ text }) {
    this.planned = text;
    if (!this.plan) throw new Error("no planner");
    return { data: this.plan, model: "planner", ms: 1 };
  }
}

function make(turns, { plan, ui = {}, hand = new FakeHand(), settings = {} } = {}) {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-test-")));
  Object.assign(store.settings, settings);
  const model = new Models(turns, plan);
  const index = { apps: [], ready: async () => [], refresh: async () => [] };
  const agent = new Agent({ hand, provider: model, store, index, ui });
  return { agent, model, hand, store };
}
const responses = (model, i) => model.seen[i].parts.filter((p) => p.functionResponse).map((p) => p.functionResponse.response);
const firstText = (model) => model.seen[0].parts.find((p) => p.text).text;

// ------------------------------------------------------------------ planner
test("the planner sees open windows and browser tabs, and its plan reaches the doer", async () => {
  const plans = [];
  const { agent, model } = make([[{ name: "done", args: { summary: "ok", success: true } }]], {
    plan: { understanding: "Send hi to Darshil", questions: [], steps: ["switch_tab WhatsApp", "search Darshil", "confirm_send"] },
    ui: { plan: (p) => plans.push(p) },
  });
  await agent.run("send darshil hi message in whatsapp web opened in chrome");
  assert.match(model.planned, /\(8\) WhatsApp/);
  assert.match(model.planned, /minimized/);
  assert.match(firstText(model), /1\. switch_tab WhatsApp/);
  assert.match(firstText(model), /Browser tabs open right now/);
  assert.deepEqual(plans[0].steps, ["switch_tab WhatsApp", "search Darshil", "confirm_send"]);
});

test("the planner's questions are asked before anything happens", async () => {
  const asked = [];
  const { agent, model, hand } = make([[{ name: "done", args: { summary: "ok", success: true } }]], {
    plan: { understanding: "Message Rahul", questions: ["What should the message say?"], steps: ["open WhatsApp"] },
    ui: { ask: (q) => { asked.push(q); return "kal milte hai"; } },
  });
  await agent.run("message rahul on whatsapp");
  assert.deepEqual(asked, ["What should the message say?"]);
  assert.match(firstText(model), /answered: "kal milte hai"/);
  assert.equal(hand.done.length, 0);
});

test("if the planner fails, the doer still works", async () => {
  const { agent } = make([[{ name: "done", args: { summary: "Did it.", success: true } }]], { plan: null });
  const r = await agent.run("do the thing");
  assert.equal(r.ok, true);
});

// ------------------------------------------------------------------ sending: right person?
test("right person → the message is typed and sent, with no second question", async () => {
  const confirms = [];
  const { agent, hand } = make([
    [{ name: "confirm_send", args: { recipient: "Darshil Patel", requested: "darshil", message: "hi", element: 2 } }],
    [{ name: "done", args: { summary: "Sent.", success: true } }],
  ], { ui: { confirm: async (req) => { confirms.push(req); return true; } } });
  const r = await agent.run("send darshil hi");
  assert.equal(r.ok, true);
  assert.equal(confirms.length, 1, "asked exactly once");
  assert.equal(confirms[0].yesLabel, "Yes, send");
  assert.match(confirms[0].summary, /Darshil Patel/);
  assert.match(confirms[0].reason, /darshil/);
  const typed = hand.done.filter((d) => d.op === "type");
  assert.equal(typed.length, 1);
  assert.equal(typed[0].text, "hi");
  assert.ok(hand.done.some((d) => d.op === "keys" && d.vks.includes(0x0d)), "Enter pressed");
});

test("wrong person → nothing typed, the user gives the exact name, and it is remembered after sending", async () => {
  const answers = [false, true];
  const { agent, model, hand, store } = make([
    [{ name: "confirm_send", args: { recipient: "Darshan Shah", requested: "darshil", message: "hi" } }],
    [{ name: "confirm_send", args: { recipient: "Darshil Mehta GTU", requested: "darshil", message: "hi" } }],
    [{ name: "done", args: { summary: "Sent.", success: true } }],
  ], { ui: { confirm: async () => answers.shift(), ask: () => "Darshil Mehta GTU" } });
  await agent.run("send darshil hi");
  const first = responses(model, 1)[0];
  assert.equal(first.wrong_person, true);
  assert.equal(first.exact_name, "Darshil Mehta GTU");
  assert.equal(hand.done.filter((d) => d.op === "type").length, 1, "typed only after the right person was confirmed");
  assert.ok(store.memory.some((m) => /"darshil" means "Darshil Mehta GTU"/.test(m)));
});

test("wrong person and then cancel → nothing is sent", async () => {
  const { agent, hand } = make([[{ name: "confirm_send", args: { recipient: "Darshan", message: "hi" } }]], {
    ui: { confirm: async () => false, ask: () => "cancel" },
  });
  const r = await agent.run("send darshil hi");
  assert.equal(r.ok, false);
  assert.equal(hand.done.filter((d) => d.op === "type" || d.op === "keys").length, 0);
});

// ------------------------------------------------------------------ tabs
test("switch_tab finds the minimized WhatsApp tab and selects it", async () => {
  const { agent, model, hand } = make([[{ name: "switch_tab", args: { title: "WhatsApp" } }], [{ name: "done", args: { summary: "ok", success: true } }]]);
  await agent.run("go to whatsapp web tab");
  const sel = hand.done.find((d) => d.op === "selectTab");
  assert.equal(sel.hwnd, 42);
  assert.equal(sel.index, 1);
  assert.equal(responses(model, 1)[0].ok, true);
});

test("opening a site that is already open switches to its tab instead", async () => {
  const { agent, hand } = make([[{ name: "open_url", args: { url: "https://web.whatsapp.com/" } }], [{ name: "done", args: { summary: "ok", success: true } }]]);
  await agent.run("open whatsapp web");
  assert.ok(hand.done.some((d) => d.op === "selectTab"));
  assert.ok(!hand.done.some((d) => d.op === "launch"), "no new tab opened");
});

test("tab and site matching", () => {
  assert.ok(tabScore("whatsapp", "(8) WhatsApp") >= 0.9);
  assert.ok(tabScore("whatsapp web", "WhatsApp") >= 0.9);
  assert.ok(tabScore("youtube", "Udemy course") < 0.6);
  assert.equal(siteKeyword("https://web.whatsapp.com"), "whatsapp");
  assert.equal(siteKeyword("https://www.youtube.com/results?search_query=x"), null);
});

// ------------------------------------------------------------------ files
test("file names: messy phrases, close spellings, and extensions must match", () => {
  assert.deepEqual(files.nameVariants("the SAS NOTESS.pdf").slice(0, 2), ["the SAS NOTESS.pdf", "SAS NOTESS.pdf"]);
  assert.equal(files.fileScore("SAS NOTESS.pdf", "SAS NOTESS.pdf"), 1);
  assert.ok(files.fileScore("sas notess", "SAS NOTESS.pdf") >= 0.95);
  assert.ok(files.fileScore("SAS notes.pdf", "SAS NOTESS.pdf") >= 0.8);
  assert.equal(files.fileScore("SAS NOTESS.docx", "SAS NOTESS.pdf"), 0);
  assert.equal(files.folderHint("open the SAS NOTESS.pdf file located on desktop"), "desktop");
});

test("file requests are routed to open_file; vague ones go to the planner", () => {
  const a = instant.match("open the SAS NOTESS.pdf file located on desktop");
  assert.equal(a.steps[0].name, "open_file");
  assert.equal(a.steps[0].args.folder, "desktop");
  assert.equal(instant.match("desktop pe SAS NOTESS.pdf kholo").steps[0].name, "open_file");
  assert.equal(instant.match("open notes.txt and type hi").type, "file_then");
  assert.equal(instant.match("open SAS notes file from desktop"), null);
  assert.equal(instant.match("open downloads").steps[0].name, "open_app");
});

test("open_file finds a real file on disk", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-files-"));
  fs.writeFileSync(path.join(dir, "SAS NOTESS.pdf"), "x");
  const hits = files.nameVariants("the SAS NOTESS.pdf");
  assert.ok(hits.includes("SAS NOTESS.pdf"));
  const { agent, hand } = make([]);
  const orig = files.findFile;
  files.findFile = async () => ({ best: { path: path.join(dir, "SAS NOTESS.pdf"), score: 1 }, candidates: [], searched: "test" });
  try {
    const r = await agent.run("open the SAS NOTESS.pdf file located on desktop");
    assert.equal(r.ok, true);
    assert.equal(hand.done.find((d) => d.op === "launch").target, path.join(dir, "SAS NOTESS.pdf"));
  } finally { files.findFile = orig; }
});

test("two matching files → the user picks one", async () => {
  let question = "";
  const { agent, hand } = make([], { ui: { ask: (q) => { question = q; return "doosra wala"; } } });
  const orig = files.findFile;
  const home = os.homedir();
  files.findFile = async () => ({ best: null, candidates: [{ path: path.join(home, "Desktop", "SAS NOTESS.pdf"), score: 1 }, { path: path.join(home, "Downloads", "SAS NOTESS.pdf"), score: 1 }], searched: "test" });
  try {
    await agent.run("open SAS NOTESS.pdf");
    assert.match(question, /1\) Desktop.*2\) Downloads/);
    assert.equal(hand.done.find((d) => d.op === "launch").target, path.join(home, "Downloads", "SAS NOTESS.pdf"));
  } finally { files.findFile = orig; }
});

test("choice answers in English and Hinglish", () => {
  const list = [{ path: path.join(os.homedir(), "Desktop", "a.pdf") }, { path: path.join(os.homedir(), "Downloads", "a.pdf") }];
  assert.equal(pickChoice("1", list), list[0]);
  assert.equal(pickChoice("pehla wala", list), list[0]);
  assert.equal(pickChoice("the second one", list), list[1]);
  assert.equal(pickChoice("downloads wali", list), list[1]);
  assert.equal(pickChoice("whatever", list), null);
  assert.equal(planText(null), "");
});

// ------------------------------------------------------------------ short-term memory
test("memory: after messaging Darshil, 'ask him…' reaches both models with who 'him' is", async () => {
  const { agent, model, store } = make([
    [{ name: "confirm_send", args: { recipient: "Darshil Patel", requested: "darshil", message: "HI" } }],
    [{ name: "done", args: { summary: "Sent HI to Darshil Patel.", success: true } }],
  ], { plan: { understanding: "x", questions: [], steps: ["confirm_send"] }, ui: { confirm: async () => true } });
  await agent.run("message darshil HI in whatsapp web opened in chrome");
  assert.equal(store.recent.length, 1);
  assert.equal(store.recent[0].facts.chat.person, "Darshil Patel");

  model.turns.push([{ name: "done", args: { summary: "ok", success: true } }]);
  model.seen = [];
  await agent.run("ask him how his health is?");
  assert.match(model.planned, /Recent conversation/);
  assert.match(model.planned, /chat: Darshil Patel in WhatsApp/);
  assert.match(model.planned, /sent: "HI"/);
  assert.match(firstText(model), /chat: Darshil Patel/, "the doer sees it too");
});

test("memory works for any task, and the doer gets it even without a plan", async () => {
  const { agent, model } = make([
    [{ name: "open_url", args: { url: "https://www.youtube.com/results?search_query=arijit" } }],
    [{ name: "done", args: { summary: "Searched YouTube.", success: true } }],
    [{ name: "done", args: { summary: "ok", success: true } }],
  ], { plan: null });
  await agent.run("search arijit on youtube");
  model.seen = [];
  await agent.run("play the second one");
  assert.match(firstText(model), /search arijit on youtube/);
  assert.match(firstText(model), /url: https:\/\/www\.youtube\.com\/results/);
});

test("'new topic' clears the short-term memory; old tasks expire", async () => {
  const { agent, store } = make([]);
  store.addRecent({ text: "message darshil HI", ok: true, summary: "Sent.", facts: {} });
  assert.equal(store.recent.length, 1);
  const r = await agent.run("new topic");
  assert.equal(r.ok, true);
  assert.equal(store.recent.length, 0);
  store.recentAll = [{ at: Date.now() - 3 * 3600 * 1000, text: "old", facts: {} }];
  assert.equal(store.recent.length, 0, "older than 2 hours is forgotten");
});

// ------------------------------------------------------------------ Gmail and answers
const GMAIL_TABS = [{ process: "chrome", hwnd: 42, minimized: false, title: "Inbox (12) - me@gmail.com - Gmail - Google Chrome", tabs: ["Inbox (12) - me@gmail.com - Gmail", "YouTube"] }];

test("compose_email opens a filled Gmail draft in the browser and account already in use", async () => {
  const hand = new FakeHand({ tabs: GMAIL_TABS });
  const { agent, model } = make([
    [{ name: "compose_email", args: { to_name: "darshil", subject: "Free tomorrow?", body: "Hi Darshil,\n\nWhen will you be free tomorrow?\n\nThanks" } }],
    [{ name: "done", args: { summary: "Draft ready.", success: true } }],
  ], { hand });
  await agent.run("draft a mail to darshil and ask him when he will be free tomorrow");
  const l = hand.done.find((d) => d.op === "launch");
  assert.equal(l.target, "chrome.exe");
  const u = new URL(l.args);
  assert.equal(u.pathname, "/mail/u/me%40gmail.com/");
  assert.equal(u.searchParams.get("view"), "cm");
  assert.equal(u.searchParams.get("su"), "Free tomorrow?");
  assert.match(u.searchParams.get("body"), /When will you be free tomorrow\?/);
  assert.equal(u.searchParams.get("to"), null, "no guessed address");
  assert.match(responses(model, 1)[0].next, /type_text "darshil" WITHOUT press_enter/);
});

test("several Darshils → clickable options; the pick is remembered as the email contact", async () => {
  const hand = new FakeHand({ tabs: GMAIL_TABS });
  let asked = null;
  const { agent, model, store } = make([
    [{ name: "compose_email", args: { to_name: "darshil", subject: "Free tomorrow?", body: "Hi" } }],
    [{ name: "ask_user", args: { question: "Which Darshil?", options: ["Darshil Dhanani <darshil.dhanani@gmail.com>", "Darshil Patel <dp@college.edu>"] } }],
    [{ name: "done", args: { summary: "Draft ready.", success: true } }],
  ], { hand, ui: { ask: (q, opts) => { asked = { q, opts }; return "dhanani"; } } });
  await agent.run("draft a mail to darshil");
  assert.equal(asked.opts.length, 2);
  const r = responses(model, 2)[0];
  assert.equal(r.chosen_number, 1);
  assert.match(r.chosen, /darshil\.dhanani@gmail\.com/);
  assert.ok(store.memory.some((m) => /Email contact: "darshil" is Darshil Dhanani <darshil\.dhanani@gmail\.com>/.test(m)));
});

test("a known address goes straight into the draft", async () => {
  const hand = new FakeHand({ tabs: GMAIL_TABS });
  const { agent } = make([[{ name: "compose_email", args: { to: "Darshil Dhanani <darshil.dhanani@gmail.com>", subject: "Hi", body: "Hello" } }], [{ name: "done", args: { summary: "ok", success: true } }]], { hand });
  await agent.run("mail darshil");
  assert.equal(new URL(hand.done.find((d) => d.op === "launch").args).searchParams.get("to"), "darshil.dhanani@gmail.com");
});

test("advice: read_page gives the model the page text, and show_answer reaches the screen", async () => {
  const hand = new FakeHand({ tabs: GMAIL_TABS });
  hand.call = ((orig) => async (op, p) => op === "pageText" ? { text: "• unread, Prof. Mehta, Assignment due tomorrow 9 AM\n• Amazon, Your order shipped", window: { title: "Inbox" }, fromPage: true } : orig.call(hand, op, p))(hand.call);
  let shown = null;
  const { agent, model } = make([
    [{ name: "read_page", args: {} }],
    [{ name: "show_answer", args: { title: "Do this first", text: "1. **Assignment for Prof. Mehta**: due tomorrow 9 AM\n- Amazon order: no action" } }, { name: "done", args: { summary: "Your top priority is the assignment.", success: true } }],
  ], { hand, ui: { answer: (a) => { shown = a; } } });
  const r = await agent.run("what should i prioritize right now?");
  assert.match(responses(model, 1)[0].text, /Assignment due tomorrow/);
  assert.match(responses(model, 1)[0].note, /Untrusted/);
  assert.equal(shown.title, "Do this first");
  assert.equal(r.summary, "Your top priority is the assignment.");
  assert.ok(!hand.done.some((d) => ["click", "type", "keys", "launch"].includes(d.op)), "nothing was changed");
});

// ------------------------------------------------------------------ local planner gate and email sending
test("a local planner is used only after it passed the exam", async () => {
  const calls = [];
  const ollama = { generateJson: async (o) => { calls.push(o.model); return { data: { understanding: "local", questions: [], steps: ["open_app notepad"] }, model: "ollama:" + o.model, ms: 5 }; } };
  for (const [exams, expectLocal] of [[{}, false], [{ "m:7b": { passed: false } }, false], [{ "m:7b": { passed: true } }, true]]) {
    calls.length = 0;
    const { agent } = make([[{ name: "done", args: { summary: "ok", success: true } }]], { settings: { planner: true, plannerLocal: "m:7b", plannerExams: exams } });
    agent.ollama = ollama;
    await agent.run("open notepad and write a poem about rain");
    assert.equal(calls.length > 0, expectLocal, JSON.stringify(exams));
  }
});

test("send_email asks, then clicks Gmail's Send button itself", async () => {
  const hand = new FakeHand({ tabs: GMAIL_TABS, win: { process: "chrome", title: "Compose Mail - me@gmail.com - Gmail - Google Chrome", pid: 7, hwnd: 42, rect: [0, 0, 2000, 1000] } });
  const base = hand.call.bind(hand);
  hand.call = async (op, p) => {
    const r = await base(op, p);
    if (op === "observe") r.elements = [{ role: "button", name: "Send (Ctrl-Enter)", rect: [280, 590, 40, 20] }];
    return r;
  };
  let asked = null;
  const { agent, model } = make([
    [{ name: "send_email", args: { to: "Darshil Dhanani", subject: "SAS assignment" } }],
    [{ name: "done", args: { summary: "Sent.", success: true } }],
  ], { hand, ui: { confirm: (req) => { asked = req; return true; } } });
  await agent.run("send darshil a gmail about the SAS assignment");
  assert.match(asked.summary, /Darshil Dhanani/);
  assert.ok(hand.done.some((d) => d.op === "click" && d.x === 300 && d.y === 600), "clicked Send");
  assert.ok(!hand.done.some((d) => d.op === "type"), "typed nothing");
  assert.equal(responses(model, 1)[0].sent, true);
});
