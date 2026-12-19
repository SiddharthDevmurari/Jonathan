"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseChord, KEY_HELP } = require("../src/engine/keys");
const { score, rank, decide, cleanQuery } = require("../src/engine/apps");
const instant = require("../src/engine/instant");
const { classify, voiceAnswer } = require("../src/engine/safety");
const { validate, TOOLS } = require("../src/engine/tools");

// ---------------------------------------------------------------- keys
test("chords parse, including a lone Windows key and F-keys", () => {
  assert.deepEqual(parseChord("win").vks, [0x5b]);
  assert.deepEqual(parseChord("ctrl+shift+t").vks, [0x11, 0x10, 0x54]);
  assert.deepEqual(parseChord("alt+f4").vks, [0x12, 0x73]);
  assert.deepEqual(parseChord("ctrl++").vks, [0x11, 0xbb]);
  assert.deepEqual(parseChord("Ctrl + L").vks, [0x11, 0x4c]);
  assert.deepEqual(parseChord("page down").vks, [0x22]);
  assert.deepEqual(parseChord("volume up").vks, [0xaf]);
  assert.ok(parseChord("ctrl+banana").error.includes("banana"));
  assert.ok(parseChord("ctrl+a+b").error);
});

test("every key the prompt advertises is accepted by the validator", () => {
  const listed = KEY_HELP.split(/Keys: |\. Join/)[1];
  const names = listed.replace(/\(alone 'win' opens Start\)/, "").replace(/modifiers /, "").split(/[;,]\s*/).flatMap((s) => s.trim().split(/\s+/));
  for (const n of names) {
    if (!n || n === "a-z" || n === "0-9" || n === "f1-f24") continue;
    assert.equal(parseChord(n).error, undefined, `advertised key "${n}" must parse`);
  }
});

// ---------------------------------------------------------------- apps
const APPS = [
  "MyASUS", "Armoury Crate", "Armoury Crate Notice", "Google Chrome", "Google Drive", "Calculator", "Notepad", "Settings",
  "WSL Settings", "Telegram", "Uninstall Telegram", "File Explorer", "Visual Studio Code", "Microsoft Edge", "Node.js",
  "Node.js command prompt", "MySQL Shell", "MySQL Workbench 8.0 CE", "Paint", "Word",
].map((name) => ({ name, appId: name }));
const pick = (q) => { const d = decide(rank(q, APPS)); return d && d.name; };

test("fuzzy app names resolve to the right app", () => {
  assert.equal(pick("my asus"), "MyASUS");
  assert.equal(pick("armory create"), "Armoury Crate");
  assert.equal(pick("armoury"), "Armoury Crate");
  assert.equal(pick("chrome"), "Google Chrome");
  assert.equal(pick("calc"), "Calculator");
  assert.equal(pick("vs code"), "Visual Studio Code");
  assert.equal(pick("telegram"), "Telegram");
  assert.equal(pick("settings"), "Settings");
  assert.equal(pick("notepad app"), "Notepad");
  assert.equal(pick("calculator wala app"), "Calculator");
});

test("ambiguous or unknown names don't guess", () => {
  assert.equal(pick("mysql"), null);
  assert.equal(pick("whatsapp"), null);
  assert.equal(pick("zzzz"), null);
});

test("uninstallers rank below the app", () => {
  assert.ok(score("telegram", "Uninstall Telegram") < 0.6);
  assert.equal(cleanQuery("the Notepad app"), "notepad");
});

// ---------------------------------------------------------------- instant
const m = (t) => instant.match(t, () => true);
test("instant commands understand English and Hinglish", () => {
  assert.deepEqual(m("WhatsApp kholo").steps[0], { name: "open_app", args: { name: "whatsapp" } });
  assert.deepEqual(m("open my asus").steps[0].args, { name: "my asus" });
  assert.deepEqual(m("Hey Jonathan, chrome open karo please").steps[0].args, { name: "chrome" });
  assert.equal(m("volume badhao").steps[0].args.keys, "volumeup");
  assert.equal(m("naya tab").steps[0].args.keys, "ctrl+t");
  assert.equal(m("band karo").steps[0].args.keys, "alt+f4");
  assert.equal(m("thoda neeche scroll karo").steps[0].args.direction, "down");
  assert.equal(m("thoda neeche scroll karo").steps[0].args.amount, 3);
  assert.equal(m("bluetooth settings kholo").steps[0].args.url, "ms-settings:bluetooth");
  assert.equal(m("stop").type, "stop");
  assert.equal(m("ruko").type, "stop");
});

test("youtube and google searches become URLs", () => {
  assert.match(m("youtube pe arijit singh songs chalao").steps[0].args.url, /youtube\.com\/results\?search_query=arijit%20singh%20songs$/);
  assert.match(m("search lofi music on youtube").steps[0].args.url, /search_query=lofi%20music$/);
  assert.match(m("google pe weather search karo").steps[0].args.url, /google\.com\/search\?q=weather$/);
  assert.equal(m("open youtube").steps[0].name, "open_app");
});

test("compound requests open the app locally, the model does the rest", () => {
  const r = m("WhatsApp kholo aur Rahul ko hi bhejo");
  assert.equal(r.type, "open_then");
  assert.equal(r.app, "whatsapp");
  assert.equal(m("open whatsapp and send hi to rahul").app, "whatsapp");
  assert.equal(instant.match("open whatsapp and send hi", () => false), null);
});

test("free-form requests go to the model", () => {
  assert.equal(m("what is on my screen"), null);
  assert.equal(m("rahul ko hi bhejo"), null);
  assert.equal(m("open it"), null);
});

test("typing keeps the user's original casing", () => {
  assert.equal(m("type Hello World").steps[0].args.text, "Hello World");
  assert.equal(m("Namaste Duniya likho").steps[0].args.text, "Namaste Duniya");
});

// ---------------------------------------------------------------- safety
const WA = { process: "chrome", title: "WhatsApp - Google Chrome" };
const keys = (k) => validate("press_keys", { keys: k }).args;
test("sending in a messenger asks first, even hands-free", () => {
  assert.equal(classify("press_keys", keys("enter"), { window: WA, focus: { role: "edit", name: "Type a message" } }).verdict, "confirm");
  const r = classify("type_text", { text: "hi", press_enter: true }, { window: WA, mode: "handsfree" });
  assert.equal(r.verdict, "confirm");
  assert.equal(r.kind, "send");
  assert.equal(r.voiceOk, true);
});

test("Enter in a normal search box doesn't ask", () => {
  assert.equal(classify("press_keys", keys("enter"), { window: { process: "chrome", title: "Google - Google Chrome" }, focus: { role: "edit", name: "Search" } }).verdict, "allow");
});

test("risky button names ask; voice can't approve money or deletion", () => {
  const pay = classify("click", { target: "Place order" }, { window: {}, target: { role: "button", name: "Place order" } });
  assert.equal(pay.kind, "pay");
  assert.equal(pay.voiceOk, false);
  const del = classify("click", { target: "Delete" }, { window: {}, target: { role: "button", name: "Delete" } });
  assert.equal(del.kind, "delete");
  assert.equal(classify("click", { target: "Sort by" }, { window: {}, target: { role: "button", name: "Sort by" } }).verdict, "allow");
  assert.equal(classify("click", { target: "भेजें" }, { window: {}, target: { role: "button", name: "भेजें" } }).kind, "send");
});

test("passwords and dangerous commands are refused", () => {
  assert.equal(classify("type_text", { text: "secret" }, { window: {}, focus: { role: "edit", password: true } }).verdict, "deny");
  const t = { process: "WindowsTerminal", title: "PowerShell" };
  assert.equal(classify("type_text", { text: "Remove-Item C:\\ -Recurse -Force" }, { window: t }).verdict, "deny");
  assert.equal(classify("type_text", { text: "dir" }, { window: t }).kind, "run");
  assert.equal(classify("open_url", { url: "file:///C:/x" }, {}).verdict, "deny");
});

test("closing asks in careful mode, not in hands-free", () => {
  assert.equal(classify("press_keys", keys("alt+f4"), { window: {}, mode: "careful" }).verdict, "confirm");
  assert.equal(classify("press_keys", keys("alt+f4"), { window: {}, mode: "handsfree" }).verdict, "allow");
});

test("the model's effect can only add caution", () => {
  assert.equal(classify("click", { target: "OK", effect: "delete" }, { window: {} }).kind, "delete");
  assert.equal(classify("click", { target: "Delete", effect: "none" }, { window: {}, target: { name: "Delete" } }).verdict, "confirm");
});

test("voice answers", () => {
  for (const y of ["haan", "Haan bhej do", "yes", "ok", "theek hai", "हाँ"]) assert.equal(voiceAnswer(y), true, y);
  for (const n of ["nahi", "no", "mat karo", "cancel", "नहीं"]) assert.equal(voiceAnswer(n), false, n);
  assert.equal(voiceAnswer("what?"), null);
});

// ---------------------------------------------------------------- tools
test("validation turns bad calls into fixable errors", () => {
  const obs = { elements: [{}, {}] };
  assert.match(validate("click", { element: 9, target: "x" }, obs).error, /does not exist/);
  assert.match(validate("click", { x: 1200, y: 5, target: "x" }, obs).error, /0 to 1000/);
  assert.match(validate("press_keys", { keys: "hyper+q" }).error, /Unknown key/);
  assert.match(validate("fly", {}).error, /Unknown tool/);
  assert.equal(validate("open_url", { url: "www.example.com" }).args.url, "https://www.example.com");
  assert.equal(validate("click", { element: 2, target: "x" }, obs).ok, true);
  assert.equal(TOOLS.every((t) => t.parameters.type === "object"), true);
});

test("every channel the windows and main process use is allowed by the preload bridge", () => {
  const fs = require("node:fs"), path = require("node:path");
  const pre = fs.readFileSync(path.join(__dirname, "../src/main/preload.js"), "utf8");
  const set = (name) => new Set([...pre.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
  const INVOKE = set("INVOKE"), EVENTS = set("EVENTS");
  const ui = path.join(__dirname, "../src/ui");
  for (const f of fs.readdirSync(ui).filter((f) => f.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(ui, f), "utf8");
    for (const m of src.matchAll(/J\.on\("([^"]+)"/g)) assert.ok(EVENTS.has(m[1]), `${f} listens to "${m[1]}", which preload blocks`);
    for (const m of src.matchAll(/J\.invoke\("([^"]+)"/g)) assert.ok(INVOKE.has(m[1]), `${f} invokes "${m[1]}", which preload blocks`);
  }
  const main = fs.readFileSync(path.join(__dirname, "../src/main/main.js"), "utf8");
  for (const m of main.matchAll(/send\(\w+, "([^"]+)"/g)) assert.ok(EVENTS.has(m[1]), `main sends "${m[1]}", which preload blocks`);
});

test("'X on chrome' opens the site in that browser; sentences never go to Windows search", async () => {
  const instant = require("../src/engine/instant");
  assert.deepEqual(instant.match("open the whatsapp web on chrome").steps[0], { name: "open_url", args: { url: "https://web.whatsapp.com", browser: "chrome" } });
  assert.equal(instant.match("chrome pe youtube kholo").steps[0].args.browser, "chrome");
  assert.equal(instant.match("open the chrome").steps[0].args.name, "chrome");
  assert.equal(instant.match("open my asus").steps[0].args.name, "my asus");
  const { AppOpener } = require("../src/engine/apps");
  const typed = [];
  const op = new AppOpener({ hand: { call: async (o, p) => { typed.push(o); return {}; } }, index: { apps: [] } });
  const r = await op.searchAndOpen("whatsapp web on chrome", []);
  assert.equal(r.ok, false);
  assert.equal(typed.length, 0, "nothing typed into Windows search");
});

test("Jonathan's own Esc press doesn't trigger its Esc stop key", async () => {
  const { Agent } = require("../src/engine/agent");
  const { Store } = require("../src/engine/store");
  const os = require("node:os"), fs = require("node:fs"), path = require("node:path");
  const log = [];
  const hand = { call: async (op, p) => { log.push(op === "keys" ? "esc" : op); return {}; } };
  const a = new Agent({ hand, provider: {}, store: new Store(fs.mkdtempSync(path.join(os.tmpdir(), "j-"))), index: { apps: [] }, ui: { killSwitch: (on) => log.push(on ? "stopkey-on" : "stopkey-off") } });
  a.busy = true;
  await a.pressEscape();
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(log, ["stopkey-off", "esc", "stopkey-on"]);
});
