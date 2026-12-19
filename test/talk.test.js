// Jonathan talking back: the talk tool, the box's picks, and playing a pick on Spotify (if installed) or YouTube.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Agent } = require("../src/engine/agent");
const { Store } = require("../src/engine/store");
const { validate } = require("../src/engine/tools");
const talk = require("../src/engine/talk");
const planner = require("../src/engine/planner");
const instant = require("../src/engine/instant");

const BEATLES = ["Here Comes the Sun — The Beatles", "Let It Be — The Beatles", "Hey Jude — The Beatles", "Come Together — The Beatles"];

class FakeHand {
  constructor() { this.done = []; this.win = { process: "explorer", title: "Desktop", pid: 7, hwnd: 1, class: "Progman", rect: [0, 0, 1000, 800] }; }
  async call(op, p = {}) {
    switch (op) {
      case "observe": return { window: this.win, monitor: [0, 0, 2000, 1000], image: "AAAA", elements: [] };
      case "windows": return { windows: [this.win] };
      case "foreground": return { window: this.win };
      case "thumb": return { px: new Array(64).fill(1) };
      case "waitChange": return { changed: true, cells: [100], frac: [0.5], ms: 5 };
      default: this.done.push({ op, ...p }); return {};
    }
  }
}
class ScriptedModel {
  constructor(turns) { this.turns = turns; this.calls = 0; }
  async generate() {
    this.calls++;
    const calls = this.turns.shift() || [{ name: "done", args: { summary: "end", success: true } }];
    return { calls, text: "", content: { role: "model", parts: calls.map((c) => ({ functionCall: c })) }, model: "fake", ms: 1 };
  }
}
function make(turns, { apps = [], ui = {} } = {}) {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-talk-")));
  store.settings.planner = false;
  const model = new ScriptedModel(turns), hand = new FakeHand();
  const index = { apps, ready: async () => apps, refresh: async () => apps };
  return { agent: new Agent({ hand, provider: model, store, index, ui }), model, hand, store };
}

test("talk: validation keeps it short and safe", () => {
  assert.equal(validate("talk", {}).ok, false, "needs something to say");
  const v = validate("talk", { say: "  Try   these!  ", options: ["A", "A", "", "B", "C", "D", "E", "F", "G"], then: "dance" });
  assert.equal(v.args.say, "Try these!");
  assert.deepEqual(v.args.options, ["A", "B", "C", "D", "E", "F"], "deduped, empty dropped, max 6");
  assert.equal(v.args.then, "none", "unknown 'then' → none");
  assert.equal(validate("talk", { say: "Hi!" }).args.options, undefined);
  assert.equal(validate("talk", { say: "Which one would you like to hear?", options: ["Yesterday — The Beatles", "Help!"] }).args.then, "play", "no 'then' on music → play");
  assert.equal(validate("talk", { say: "Try one of these places.", options: ["Cafe A", "Cafe B"] }).args.then, "none");
  assert.equal(validate("talk", { say: "Beatles ke gaane sunne ka mood hai?", options: ["Yesterday — The Beatles"], then: "none" }).args.then, "play", "songs offered with 'none' still play");
});

test("talk: the box is the answer: one model turn, the picks go into short-term memory, nothing said twice", async () => {
  const shown = [], said = [];
  const { agent, model, store } = make([[{ name: "talk", args: { say: "Here Comes the Sun is perfect for a calm day.", title: "Beatles picks", options: BEATLES, then: "play" } }]],
    { ui: { talk: (a) => shown.push(a), say: (t) => said.push(t) } });
  const out = await agent.run("what do you think, what song of the Beatles should I listen to?");
  assert.equal(out.ok, true);
  assert.equal(model.calls, 1, "no extra 'done' turn");
  assert.equal(shown.length, 1);
  assert.deepEqual(shown[0].options, BEATLES);
  assert.deepEqual(said, [], "the box speaks itself; the summary isn't said again");
  assert.match(agent.recentText(), /offered \(pick = play\): 1\. Here Comes the Sun — The Beatles, 2\. Let It Be/);
  assert.equal(store.recent.length, 1);
});

test("picks: numbers, ordinals, Hinglish and song names become the request that plays it", () => {
  const st = { options: BEATLES, then: "play" };
  const cases = {
    "ok i like to listen this let it be song": 1, "play the second one": 1, "doosra wala": 1, "Hey Jude please": 2,
    "number 4": 3, "the first one.": 0, "haan wahi come together": 3,
  };
  for (const [said, i] of Object.entries(cases)) assert.equal(talk.pick(said, st)?.index, i, said);
  for (const said of ["open notepad", "play something else", "what's the weather", ""]) assert.equal(talk.pick(said, st), null, said);
  assert.equal(talk.pick("2", { options: [], then: "play" }), null, "nothing offered, nothing picked");
  assert.equal(talk.requestFor(BEATLES[1], "play", { spotify: true }), "play Let It Be The Beatles on spotify");
  assert.equal(talk.requestFor(BEATLES[1], "play"), "play Let It Be The Beatles on youtube");
  assert.equal(talk.requestFor("Café Coffee Day — Baner", "open"), "open Café Coffee Day Baner");
  assert.equal(talk.requestFor("Interstellar (2014)", "none"), "tell me more about Interstellar 2014");
});

test("picks: the rewritten request is an instant command (no model wait to open the search)", () => {
  for (const spotify of [true, false]) {
    const m = instant.match(talk.requestFor(BEATLES[1], "play", { spotify }));
    assert.ok(m, "instant match");
    assert.match(JSON.stringify(m), spotify ? /spotify/ : /youtube/);
    assert.match(JSON.stringify(m), /let it be/i);
  }
});

test("planner: chat and recommendations get no plan; chained actions and inbox questions still do", () => {
  for (const t of ["what do think what song should i listen of beatles", "which movie should i watch tonight", "kaunsa gaana sunu", "how are you?"])
    assert.equal(planner.needed(t), false, t);
  for (const t of ["suggest a beatles song and play it", "what should I prioritize right now", "which email is important"])
    assert.equal(planner.needed(t), true, t);
});

test("media: no app named → the Spotify app if installed, else YouTube", async () => {
  assert.equal(talk.hasSpotify([{ name: "Spotify" }]), true);
  assert.equal(talk.hasSpotify([{ name: "Spotlight" }, { name: "Notepad" }]), false);
  const play = [[{ name: "media", args: { action: "play", query: "let it be the beatles" } }]];
  const withApp = make(JSON.parse(JSON.stringify(play)), { apps: [{ name: "Spotify", target: "spotify.exe" }] });
  await withApp.agent.run("play let it be");
  assert.ok(withApp.hand.done.some((d) => d.op === "launch" && d.target === "spotify:search:let%20it%20be%20the%20beatles"), JSON.stringify(withApp.hand.done));
  const without = make(JSON.parse(JSON.stringify(play)));
  await without.agent.run("play let it be");
  const ops = JSON.stringify(without.hand.done);
  assert.match(ops, /youtube\.com\/results\?search_query=let%20it%20be%20the%20beatles/);
  assert.doesNotMatch(ops, /spotify:search/);
});
