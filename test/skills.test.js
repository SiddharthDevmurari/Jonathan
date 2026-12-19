"use strict";
// Skills: links, validation, instant phrases, planner gating, and running them through the agent
// with a fake screen, fake input and a fake home folder. Nothing on the real PC is touched.
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/engine/skills");
const { validate } = require("../src/engine/tools");
const instant = require("../src/engine/instant");
const planner = require("../src/engine/planner");
const { Agent } = require("../src/engine/agent");
const { Store } = require("../src/engine/store");

// ------------------------------------------------------------------ links
test("maps links: search and directions", () => {
  assert.equal(S.mapsUrl({ action: "search", query: "cafes near me" }), "https://www.google.com/maps/search/?api=1&query=cafes%20near%20me");
  assert.equal(
    S.mapsUrl({ action: "directions", destination: "Mumbai Airport", mode: "transit" }),
    "https://www.google.com/maps/dir/?api=1&destination=Mumbai%20Airport&travelmode=transit",
  );
  assert.match(S.mapsUrl({ action: "directions", origin: "Andheri", destination: "Bandra" }), /origin=Andheri&destination=Bandra/);
});

test("calendar links: timed event, all-day, past midnight, guests, views", () => {
  const u = S.calendarUrl({ action: "create", title: "Project sync", date: "2026-12-22", start: "17:00", guests: "a@x.com,b@y.in", location: "Google Meet" });
  assert.match(u, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Project%20sync&dates=20261222T170000\/20261222T180000/);
  assert.match(u, /add=a%40x\.com%2Cb%40y\.in/);
  assert.match(u, /location=Google%20Meet/);
  assert.match(S.calendarUrl({ action: "create", title: "Holiday", date: "2026-12-31" }), /dates=20261231\/20270101/);
  assert.match(S.calendarUrl({ action: "create", title: "Party", date: "2026-12-31", start: "22:00", end: "01:00" }), /dates=20261231T220000\/20270101T010000/);
  assert.equal(S.calendarUrl({ action: "day", date: "2026-01-05" }), "https://calendar.google.com/calendar/r/day/2026/1/5");
  assert.equal(S.calendarUrl({ action: "week", date: "2026-12-21" }), "https://calendar.google.com/calendar/r/week/2026/12/21");
  assert.equal(S.calendarUrl({ action: "search", query: "dentist" }), "https://calendar.google.com/calendar/r/search?q=dentist");
});

test("media and gmail links", () => {
  assert.equal(S.mediaUrl({ query: "lofi beats" }), "https://www.youtube.com/results?search_query=lofi%20beats");
  assert.equal(S.mediaUrl({ app: "ytmusic", query: "arijit" }), "https://music.youtube.com/search?q=arijit");
  assert.equal(S.mediaUrl({ app: "spotify", query: "believer" }), "https://open.spotify.com/search/believer");
  assert.equal(S.mediaUrl({ app: "spotify", query: "believer" }, { spotifyApp: true }), "spotify:search:believer");
  assert.equal(S.gmailUrl({ view: "unread" }), "https://mail.google.com/mail/u/0/#search/is%3Aunread");
  assert.equal(S.gmailUrl({ view: "search", query: "from:rahul has:attachment" }, "me@x.com"), "https://mail.google.com/mail/u/me%40x.com/#search/from%3Arahul%20has%3Aattachment");
});

// ------------------------------------------------------------------ validation
test("skill calls are validated: bad ones become feedback", () => {
  assert.match(validate("calendar", { action: "create", title: "x", date: "22-12-2026" }).error, /YYYY-MM-DD/);
  assert.match(validate("calendar", { action: "create", title: "x", guests: "Rahul" }).error, /not an email/);
  assert.match(validate("calendar", { action: "create" }).error, /title/);
  assert.match(validate("maps", { action: "directions" }).error, /destination/);
  assert.match(validate("files", { action: "rename", name: "a.txt" }).error, /new_name/);
  assert.match(validate("files", { action: "rename", name: "a.txt", new_name: "b/c" }).error, /cannot contain/);
  assert.match(validate("system", { setting: "warp_drive" }).error, /must be one of/);
  assert.equal(validate("system", { setting: "volume", value: 140 }).args.value, 100);
  assert.equal(validate("media", { action: "play" }).args.action, "resume", "play with nothing to search = resume");
  assert.equal(validate("calendar", { action: "create", title: "x", guests: "a@x.com; b@y.in" }).args.guests, "a@x.com,b@y.in");
  // A schedule for a month that is already over means the coming one.
  const y = new Date().getFullYear();
  const past = validate("plan_schedule", { goal: "x", start_date: `${y - 1}-01-01`, end_date: `${y - 1}-01-31` }).args;
  assert.ok(past.end_date >= S.ymd(new Date()) && past.start_date.endsWith("-01-01"), "moved to the coming January: " + past.start_date);
});

// ------------------------------------------------------------------ instant phrases and planner gating
test("instant: common phrases go straight to a skill", () => {
  const one = (q) => { const r = instant.match(q); return r && (r.steps ? r.steps[0] : r.step); };
  assert.deepEqual(one("set volume to 40"), { name: "system", args: { setting: "volume", value: 40 } });
  assert.deepEqual(one("brightness 70 karo"), { name: "system", args: { setting: "brightness", value: 70 } });
  assert.equal(one("battery kitni hai").args.setting, "battery");
  assert.equal(one("dark mode on").args.setting, "dark_mode");
  assert.deepEqual(one("find cafes near me"), { name: "maps", args: { action: "search", query: "cafes near me" } });
  assert.deepEqual(one("andheri station ka rasta"), { name: "maps", args: { action: "directions", destination: "andheri station" } });
  assert.equal(instant.match("play believer on spotify").type, "skill_then");
  assert.equal(one("kesariya spotify pe chalao").args.app, "spotify");
  assert.equal(one("aaj ka schedule kya hai").name, "calendar");
  assert.deepEqual(one("show unread emails"), { name: "gmail", args: { view: "unread" } });
  assert.deepEqual(one("open Jonathan in cursor"), { name: "code_editor", args: { app: "cursor", name: "jonathan" } });
  assert.deepEqual(one("ask claude what is a closure in JavaScript?"), { name: "ask_claude", args: { prompt: "what is a closure in JavaScript" } });
  assert.deepEqual(one("write Buy milk in notepad"), { name: "write_note", args: { app: "notepad", text: "Buy milk" } });
  assert.deepEqual(one("desktop pe Projects naam ka folder banao"), { name: "files", args: { action: "new_folder", name: "Projects", folder: "desktop" } });
  // A description is for the model to write, not to type as is.
  assert.equal(instant.match("write a 4 line poem about rain in notepad"), null);
  assert.equal(instant.match("rain pe ek kavita notepad me likho"), null);
  // Old shortcuts still win.
  assert.equal(one("volume up").name, "press_keys");
  assert.equal(one("search cats on youtube").name, "open_url");
});

test("planner only for requests that need one", () => {
  for (const q of ["set volume to 40", "open notepad", "find cafes near me", "dark mode on", "make the screen brighter, like 80 percent"]) assert.equal(planner.needed(q), false, q);
  for (const q of ["open notepad and write a shopping list", "send hi to rahul on whatsapp", "draft a mail to darshil", "ask him how his health is", "what should I prioritize right now?", "usko bolo kal milte hai", "open notepad, write hello"])
    assert.equal(planner.needed(q), true, q);
});

// ------------------------------------------------------------------ through the agent
class FakeHand {
  constructor() { this.done = []; this.n = 0; this.win = { process: "explorer", title: "Desktop", pid: 7, hwnd: 1, rect: [0, 0, 1000, 800] }; }
  async call(op, p = {}) {
    switch (op) {
      case "observe": return { window: this.win, monitor: [0, 0, 2000, 1000], focus: null, image: "AAAA", elements: [] };
      case "windows": return { windows: [this.win] };
      case "foreground": return { window: this.win };
      case "thumb": this.n++; return { px: new Array(p.n * p.n || 64).fill(this.n * 10) };
      case "waitChange": return { changed: true, cells: [100], frac: [0.5], ms: 5 };
      case "cursor": return { x: 0, y: 0 };
      case "volume": this.done.push({ op, ...p }); return { level: p.level !== undefined ? p.level : 55, muted: !!p.mute };
      case "power": return { hasBattery: true, percent: 80, plugged: true, minutesLeft: -1 };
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
function make(turns, { ui = {}, settings = {} } = {}) {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-skill-")));
  Object.assign(store.settings, { planner: false }, settings);
  const model = new ScriptedModel(turns);
  const hand = new FakeHand();
  const index = { apps: [], ready: async () => [], refresh: async () => [] };
  return { agent: new Agent({ hand, provider: model, store, index, ui }), model, hand };
}
const responses = (model, i) => model.seen[i].parts.filter((p) => p.functionResponse).map((p) => p.functionResponse.response);

/** Run fn with a throwaway home folder (Desktop, Downloads…), so file skills never touch the real PC. */
async function withFakeHome(fn) {
  const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, OneDrive: process.env.OneDrive, OneDriveConsumer: process.env.OneDriveConsumer };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-home-"));
  for (const d of ["Desktop", "Downloads", "Documents"]) fs.mkdirSync(path.join(home, d));
  process.env.USERPROFILE = home; process.env.HOME = home;
  delete process.env.OneDrive; delete process.env.OneDriveConsumer;
  try { return await fn(home); }
  finally { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}

test("'set volume to 40' runs with zero model calls", async () => {
  const { agent, model, hand } = make([]);
  const r = await agent.run("set volume to 40");
  assert.equal(r.ok, true);
  assert.equal(r.summary, "Volume set to 40%.");
  assert.equal(model.seen.length, 0, "no model call");
  assert.deepEqual(hand.done.find((d) => d.op === "volume"), { op: "volume", level: 40 });
});

test("a skill that finishes the job ends the task without an extra 'done' turn", async () => {
  const { agent, model } = make([[{ name: "system", args: { setting: "battery" } }]]);
  const r = await agent.run("is my laptop charging right now?");
  assert.equal(r.ok, true);
  assert.equal(r.summary, "Battery is at 80%, charging.");
  assert.equal(model.seen.length, 1, "one model turn only");
});

test("maps opens the search link in Chrome and leaves the reading to the model", async () => {
  const { agent, model, hand } = make([
    [{ name: "maps", args: { action: "search", query: "best biryani in Hyderabad" } }],
    [{ name: "done", args: { summary: "Top pick: Paradise.", success: true } }],
  ]);
  const r = await agent.run("which is the best biryani place in hyderabad? check google maps");
  assert.equal(r.summary, "Top pick: Paradise.");
  const launch = hand.done.find((d) => d.op === "launch");
  assert.equal(launch.target, "chrome.exe");
  assert.equal(launch.args, "https://www.google.com/maps/search/?api=1&query=best%20biryani%20in%20Hyderabad");
  assert.match(responses(model, 1)[0].next, /places are on screen/);
});

test("files: new folder, rename and move stay inside the user's folders", async () => {
  await withFakeHome(async (home) => {
    const { agent } = make([
      [{ name: "files", args: { action: "new_folder", name: "SAS Notes", folder: "desktop" } }],
      [{ name: "done", args: { summary: "ok", success: true } }],
    ]);
    await agent.run("create a folder called SAS Notes on the desktop please");
    assert.ok(fs.statSync(path.join(home, "Desktop", "SAS Notes")).isDirectory());

    fs.writeFileSync(path.join(home, "Desktop", "draft.txt"), "hi");
    const m2 = make([
      [{ name: "files", args: { action: "rename", name: "draft.txt", folder: "desktop", new_name: "final" } }],
      [{ name: "files", args: { action: "move", name: "final.txt", folder: "desktop", to: "documents" } }],
      [{ name: "done", args: { summary: "ok", success: true } }],
    ]);
    await m2.agent.run("rename draft.txt on desktop to final and move it to documents");
    assert.ok(fs.existsSync(path.join(home, "Documents", "final.txt")), "renamed (extension kept) and moved");
    assert.ok(!fs.existsSync(path.join(home, "Desktop", "draft.txt")));
  });
});

test("files: delete asks first (by hand, not voice), and 'no' keeps the file", async () => {
  await withFakeHome(async (home) => {
    const f = path.join(home, "Downloads", "old report.pdf");
    fs.writeFileSync(f, "x");
    let asked = null;
    const { agent, hand } = make([[{ name: "files", args: { action: "delete", name: "old report.pdf", folder: "downloads" } }]], { ui: { confirm: async (req) => { asked = req; return false; } } });
    const r = await agent.run("delete old report.pdf from downloads");
    assert.equal(asked.kind, "delete");
    assert.equal(asked.voiceOk, false);
    assert.equal(r.summary, "Okay, I kept it.");
    assert.equal(hand.done.filter((d) => d.op === "recycle").length, 0);

    const y = make([[{ name: "files", args: { action: "delete", name: "old report.pdf", folder: "downloads" } }]], { ui: { confirm: async () => true } });
    await y.agent.run("delete old report.pdf from downloads");
    assert.deepEqual(y.hand.done.find((d) => d.op === "recycle"), { op: "recycle", path: f });
  });
});

test("files: refuses to touch things outside the user's folders or the main folders themselves", async () => {
  await withFakeHome(async (home) => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-outside-"));
    const { agent, model } = make([
      [{ name: "files", args: { action: "delete", name: outside } }],
      [{ name: "files", args: { action: "delete", name: path.join(home, "Desktop") } }],
      [{ name: "done", args: { summary: "Can't.", success: false } }],
    ], { ui: { confirm: async () => true } });
    await agent.run("delete those folders");
    assert.match(responses(model, 1)[0].error, /only change files inside your own folders/);
    assert.match(responses(model, 2)[0].error, /never the main folders/);
  });
});

test("practice mode: skills do nothing and say so", async () => {
  const { agent, model, hand } = make([[{ name: "system", args: { setting: "volume", value: 10 } }], [{ name: "done", args: { summary: "ok", success: true } }]], { settings: { dryRun: true } });
  await agent.run("turn the volume way down to ten percent for me");
  assert.equal(responses(model, 1)[0].dryRun, true);
  assert.equal(hand.done.filter((d) => d.op === "volume").length, 0);
});

// ------------------------------------------------------------------ plan_schedule
const schedule = require("../src/engine/schedule");
const REQ = { goal: "become an AI engineer", start_date: "2027-01-01", end_date: "2027-01-10", day_start: "07:00", day_end: "22:00", hours_per_day: 3, weekends: "light" };

test("schedule: dates, weekly chunks, and cleaning what the model wrote", () => {
  const all = schedule.dates("2027-01-01", "2027-01-31");
  assert.equal(all.length, 31);
  assert.deepEqual(schedule.chunks(all).map((c) => c.length), [7, 7, 7, 7, 3]);
  const n = schedule.normalize({ days: [
    { date: "2027-01-01", theme: "Python", blocks: [
      { start: "06:00", end: "08:00", title: "Python basics" },           // clipped to 07:00
      { start: "07:30", end: "08:30", title: "Overlaps" },                // dropped
      { start: "18:00", end: "19:30", title: "Exercises", details: "Do 10 problems" },
      { start: "25:00", end: "26:00", title: "Bad time" },                // dropped
    ] },
    { date: "2027-02-01", theme: "Out of range", blocks: [] },          // dropped
    { date: "2027-01-01", theme: "Duplicate", blocks: [] },             // dropped
  ] }, ["2027-01-01", "2027-01-02"], REQ);
  assert.deepEqual(n.days[0].blocks.map((b) => `${b.start}-${b.end} ${b.title}`), ["07:00-08:00 Python basics", "18:00-19:30 Exercises"]);
  assert.deepEqual(n.missing, ["2027-01-02"]);
});

test("schedule: the .ics file is valid for Google Calendar import", () => {
  const ev = [{ date: "2027-01-05", start: "07:00", end: "08:30", title: "Python: lists, dicts; sets", details: "Line one\nLine two " + "x".repeat(120) }];
  const ics = schedule.toIcs(ev, { name: "AI engineer", now: new Date(Date.UTC(2026, 11, 19)) });
  assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.match(ics, /SUMMARY:Python: lists\\, dicts\\; sets\r\n/);
  assert.match(ics, /DESCRIPTION:Line one\\nLine two/);
  const start = new Date(2027, 0, 5, 7, 0).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  assert.ok(ics.includes(`DTSTART:${start}`), "times are exact (UTC)");
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, "folded: " + line);
  assert.equal(schedule.toIcs(ev, { name: "AI engineer" }).match(/UID:\S+/)[0], ics.match(/UID:\S+/)[0], "same plan, same ids: re-import doesn't duplicate");
});

/** A fake model that writes a tiny plan for whatever dates it is asked about. */
function planningModel(log) {
  return {
    seen: [], turns: [[{ name: "plan_schedule", args: { ...REQ } }]],
    async generate({ contents }) {
      this.seen.push(contents[contents.length - 1]);
      const calls = this.turns.shift() || [{ name: "done", args: { summary: "Added.", success: true } }];
      return { calls, text: "", content: { role: "model", parts: calls.map((c) => ({ functionCall: c })) }, model: "fake", ms: 1 };
    },
    async generateJson({ text }) {
      log.push(text);
      const want = [...text.matchAll(/(\d{4}-\d{2}-\d{2}) \(/g)].map((m) => m[1]);
      return { data: { days: want.map((d) => ({ date: d, theme: "Topic " + d, blocks: [{ start: "07:00", end: "09:00", title: "Study " + d }] })) }, ms: 1 };
    },
  };
}

test("plan_schedule: writes the plan a week at a time, asks, then saves one calendar file and opens Import", async () => {
  await withFakeHome(async (home) => {
    const log = [], answers = [];
    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-skill-")));
    Object.assign(store.settings, { planner: false });
    const hand = new FakeHand();
    const model = planningModel(log);
    const ui = { answer: (a) => answers.push(a), ask: async (q, opts) => { assert.deepEqual(opts, ["Yes, add them", "No"]); return "Yes, add them"; } };
    const agent = new Agent({ hand, provider: model, store, index: { apps: [], ready: async () => [], refresh: async () => [] }, ui });
    await agent.run("make my january daily schedule to become an ai engineer");
    assert.equal(log.length, 2, "10 days = 2 weekly model calls");
    assert.match(log[1], /Already planned/);
    assert.match(answers[0].title, /10 sessions/);
    const dir = path.join(home, "Documents", "Jonathan schedules");
    const [file] = fs.readdirSync(dir);
    assert.match(file, /^become an AI engineer 2027-01-01\.ics$/);
    assert.equal((fs.readFileSync(path.join(dir, file), "utf8").match(/BEGIN:VEVENT/g) || []).length, 10);
    assert.equal(hand.done.find((d) => d.op === "launch").args, "https://calendar.google.com/calendar/u/0/r/settings/export");
    const r = model.seen[1].parts.find((p) => p.functionResponse).functionResponse.response;
    assert.match(r.next, /Select file from your computer/);
  });
});

test("plan_schedule: a change request re-plans with it; 'no' adds nothing", async () => {
  await withFakeHome(async (home) => {
    const log = [];
    const replies = ["make weekends off", "no"];
    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jonathan-skill-")));
    Object.assign(store.settings, { planner: false });
    const model = planningModel(log);
    const agent = new Agent({ hand: new FakeHand(), provider: model, store, index: { apps: [], ready: async () => [], refresh: async () => [] }, ui: { ask: async () => replies.shift() } });
    const r = await agent.run("plan my january study schedule");
    assert.equal(log.length, 4, "planned twice");
    assert.match(log[2], /The user also said: make weekends off/);
    assert.equal(r.summary, "Okay, I didn't add it to your calendar.");
    assert.ok(!fs.existsSync(path.join(home, "Documents", "Jonathan schedules")), "no file written");
  });
});
