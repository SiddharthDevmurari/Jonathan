// Google sign-in, Calendar and sync, all offline: a fake Google answers, the loopback redirect is real (127.0.0.1).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const g = require("../src/engine/google");
const sync = require("../src/engine/sync");
const { Store } = require("../src/engine/store");

const memTokens = () => { let d = null; return { load: () => d, save: (x) => { d = x; }, clear: () => { d = null; }, peek: () => d }; };
const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => (body == null ? "" : JSON.stringify(body)) });
const idToken = (claims) => "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".y";

test("PKCE challenge is the SHA-256 of the verifier, and the sign-in URL asks for offline access", () => {
  const { verifier, challenge } = g.pkce();
  assert.ok(verifier.length >= 43);
  assert.equal(challenge, crypto.createHash("sha256").update(verifier).digest("base64url"));
  const u = new URL(g.authUrl({ clientId: "cid", redirectUri: "http://127.0.0.1:5555", scopes: ["openid", "email"], challenge, state: "st" }));
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.equal(u.searchParams.get("redirect_uri"), "http://127.0.0.1:5555");
  assert.equal(u.searchParams.get("scope"), "openid email");
});

test("the loopback listener refuses a wrong state and reports a cancelled sign-in", async () => {
  const a = g.catchRedirect({ state: "right", timeoutMs: 5000 });
  const base = await a.ready;
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const r = await fetch(`${base}/?state=wrong&code=abc`);
  assert.match(await r.text(), /didn't come from Jonathan/);
  await assert.rejects(a.code, /didn't match/);

  const b = g.catchRedirect({ state: "s2", timeoutMs: 5000 });
  await fetch(`${await b.ready}/?state=s2&error=access_denied`);
  await assert.rejects(b.code, /cancelled/);
});

/** A fake Google: the browser "signs in" by calling the redirect, the token endpoint answers. */
function fakeGoogle({ scope = "openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.appdata" } = {}) {
  const calls = [];
  const tokens = memTokens();
  let now = 1_000_000;
  const fetchFn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url === "https://oauth2.googleapis.com/token") {
      const p = new URLSearchParams(init.body);
      if (p.get("grant_type") === "authorization_code") {
        assert.equal(p.get("code"), "the-code");
        assert.ok(p.get("code_verifier"));
        return json(200, { access_token: "A1", refresh_token: "R1", expires_in: 3600, scope, id_token: idToken({ email: "me@example.com", name: "Me" }) });
      }
      if (p.get("refresh_token") === "dead") return json(400, { error: "invalid_grant" });
      return json(200, { access_token: "A2", expires_in: 3600 });
    }
    if (String(url).startsWith("https://oauth2.googleapis.com/revoke")) return json(200, {});
    return fakeApi(url, init);
  };
  const files = new Map();
  const events = [];
  const fakeApi = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/calendar/v3/calendars/primary/events" && init.method === "POST") {
      const ev = { id: "e" + events.length, htmlLink: "https://calendar.google.com/x", ...JSON.parse(init.body), sendUpdates: u.searchParams.get("sendUpdates") };
      events.push(ev);
      return json(200, ev);
    }
    if (u.pathname === "/calendar/v3/calendars/primary/events") return json(200, { items: events });
    if (u.pathname === "/drive/v3/files" && init.method === "GET") return json(200, { files: [...files.keys()].map((id) => ({ id })) });
    if (u.pathname.startsWith("/drive/v3/files/")) return json(200, JSON.parse(files.get(decodeURIComponent(u.pathname.split("/").pop()))));
    if (u.pathname === "/upload/drive/v3/files" && init.method === "POST") {
      const body = String(init.body);
      assert.match(body, /"parents":\["appDataFolder"\]/);
      const data = body.split("\r\n\r\n")[2].split("\r\n--")[0];
      files.set("f1", data);
      return json(200, { id: "f1" });
    }
    if (u.pathname.startsWith("/upload/drive/v3/files/") && init.method === "PATCH") { files.set(u.pathname.split("/").pop(), init.body); return json(200, { id: "f1" }); }
    return json(404, { error: { message: "unknown " + u.pathname } });
  };
  const account = new g.GoogleAccount({
    config: { clientId: "cid", clientSecret: "not-secret" }, tokens, fetchFn, now: () => now, timeZone: "Asia/Kolkata",
    open: (url) => { const q = new URL(url).searchParams; fetch(`${q.get("redirect_uri")}/?state=${q.get("state")}&code=the-code`); },
  });
  return { account, calls, tokens, events, files, tick: (ms) => { now += ms; } };
}

test("sign in through the browser keeps a lasting sign-in, refreshes it, and signs out", async () => {
  const f = fakeGoogle();
  const st = await f.account.signIn({ calendar: true, sync: true });
  assert.deepEqual([st.signedIn, st.email, st.calendar, st.sync], [true, "me@example.com", true, true]);
  assert.equal(f.tokens.peek().refresh, "R1");
  const tokenBody = new URLSearchParams(f.calls.find((c) => c.url.endsWith("/token")).init.body);
  assert.equal(tokenBody.get("client_secret"), "not-secret");

  assert.equal(await f.account.accessToken(), "A1");
  f.tick(3600 * 1000);
  assert.equal(await f.account.accessToken(), "A2", "refreshed after it ran out");

  await f.account.signOut();
  assert.equal(f.account.signedIn, false);
  assert.ok(f.calls.some((c) => c.url.includes("/revoke")));
});

test("a revoked sign-in shows as signed out instead of failing forever", async () => {
  const f = fakeGoogle();
  f.tokens.save({ refresh: "dead", access: "old", expires: 0, scopes: g.SCOPES.calendar, email: "me@example.com" });
  await assert.rejects(f.account.accessToken(), /ended/);
  assert.equal(f.account.signedIn, false);
});

test("Calendar without the Calendar permission is not offered", async () => {
  const f = fakeGoogle({ scope: "openid email profile" });
  await f.account.signIn({ calendar: false, sync: false });
  assert.equal(f.account.canCalendar, false);
  assert.equal(f.account.canSync, false);
});

test("event bodies: times, overnight, all day, Google Meet and guests", () => {
  const timed = g.eventBody({ title: "Meeting with Rahul", date: "2026-12-21", start: "17:00" }, { timeZone: "Asia/Kolkata", today: "2026-12-20" });
  assert.deepEqual(timed.start, { dateTime: "2026-12-21T17:00:00", timeZone: "Asia/Kolkata" });
  assert.deepEqual(timed.end, { dateTime: "2026-12-21T18:00:00", timeZone: "Asia/Kolkata" });
  const late = g.eventBody({ title: "Movie", date: "2026-12-31", start: "22:30", end: "01:00" }, { timeZone: "UTC" });
  assert.equal(late.end.dateTime, "2027-01-01T01:00:00");
  const allDay = g.eventBody({ title: "Holiday", date: "2026-12-25" }, {});
  assert.deepEqual([allDay.start, allDay.end], [{ date: "2026-12-25" }, { date: "2026-12-26" }]);
  const today = g.eventBody({ title: "Gym", start: "07:00" }, { timeZone: "UTC", today: "2026-12-20" });
  assert.equal(today.start.dateTime, "2026-12-20T07:00:00");
  const meet = g.eventBody({ title: "Call", date: "2026-12-22", start: "10:00", location: "Google Meet", guests: "a@x.com, not-an-email, A@X.com;b@y.org" }, {});
  assert.equal(meet.location, undefined);
  assert.equal(meet.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");
  assert.deepEqual(meet.attendees, [{ email: "a@x.com" }, { email: "b@y.org" }]);
  assert.equal(g.whenText({ start: { dateTime: "2026-12-21T17:00:00" }, end: { dateTime: "2026-12-21T18:30:00" } }), "Mon 21 Dec, 17:00–18:30");
});

test("adding events: guests are emailed only when asked, and listing reads them back", async () => {
  const f = fakeGoogle();
  await f.account.signIn();
  await f.account.addEvent({ title: "Solo", date: "2026-12-21", start: "09:00" });
  await f.account.addEvent({ title: "Team", date: "2026-12-21", start: "11:00", guests: "a@x.com" }, { notify: true });
  await f.account.addEvent({ title: "Quiet", date: "2026-12-21", start: "12:00", guests: "a@x.com" }, { notify: false });
  assert.deepEqual(f.events.map((e) => e.sendUpdates), ["none", "all", "none"]);
  const list = await f.account.listEvents({ from: "2026-12-21" });
  assert.equal(list.length, 3);
});

test("sync file lives in Drive's hidden app folder: created once, then updated", async () => {
  const f = fakeGoogle();
  await f.account.signIn();
  assert.equal(await f.account.readSync(), null);
  await f.account.writeSync({ v: 1, memory: { at: 5, data: ["likes chai"] } });
  assert.deepEqual((await f.account.readSync()).memory.data, ["likes chai"]);
  await f.account.writeSync({ v: 1, memory: { at: 6, data: ["likes coffee"] } });
  assert.deepEqual((await f.account.readSync()).memory.data, ["likes coffee"]);
  assert.equal(f.files.size, 1);
});

test("Google's downloaded client file is understood", () => {
  assert.deepEqual(g.parseClient({ installed: { client_id: "abc.apps.googleusercontent.com", client_secret: "s" } }), { clientId: "abc.apps.googleusercontent.com", clientSecret: "s" });
  assert.equal(g.parseClient({}), null);
});

// ------------------------------------------------------------------ sync merge
test("sync: the newer part wins, an older one is sent up", () => {
  const local = { settings: { at: 10, data: { mode: "careful" } }, memory: { at: 50, data: ["a"] }, people: { at: 10, data: [] } };
  const remote = { settings: { at: 20, data: { mode: "handsfree", wakeWord: true, junk: 1 } }, memory: { at: 40, data: ["b"] }, people: { at: 10, data: [] } };
  const m = sync.merge(local, remote);
  assert.deepEqual(Object.keys(m.apply), ["settings"]);
  assert.deepEqual(m.apply.settings.data, { mode: "handsfree" }, "only known, sane settings come down");
  assert.equal(m.push, true, "this PC's newer memory goes up");
  assert.deepEqual(sync.merge(local, null), { apply: {}, push: true });
});

test("sync: the first sync on a PC adds both sides together instead of wiping", () => {
  const local = { settings: { at: 99, data: { language: "english" } }, memory: { at: 99, data: ["has a dog"] },
    people: { at: 99, data: [{ id: "aaaaaa1", name: "Darshil", calls: [], email: "d@x.com" }, { id: "aaaaaa2", name: "Mom", calls: ["maa"], phone: "1" }] } };
  const remote = { settings: { at: 5, data: { mode: "handsfree", language: "hinglish" } }, memory: { at: 5, data: ["likes chai"] },
    people: { at: 5, data: [{ id: "bbbbbb1", name: "darshil", calls: [], email: "d2@x.com" }] } };
  const m = sync.merge(local, remote, { first: true });
  assert.deepEqual(m.apply.settings.data, { language: "hinglish", mode: "handsfree" });
  assert.deepEqual(m.apply.memory.data, ["likes chai", "has a dog"]);
  assert.deepEqual(m.apply.people.data.map((p) => p.name), ["darshil", "Mom"], "same name: the cloud copy wins; new people are added");
  assert.equal(m.push, true);
});

test("store: synced writes keep their time and don't echo back; local edits do", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jon-sync-"));
  const st = new Store(dir);
  const seen = [];
  st.onChange = (s) => seen.push(s);
  st.set({ maxTurns: 5 });
  assert.deepEqual(seen, [], "a setting that isn't synced doesn't trigger a sync");
  st.set({ mode: "handsfree" });
  st.remember("likes chai");
  st.savePerson({ name: "Rahul", email: "r@x.com" });
  assert.deepEqual(seen, ["settings", "memory", "people"]);
  st.applySynced("memory", ["from the other PC", 42, ""], 1234);
  st.applySynced("people", [{ name: "Darshil", email: "d@x.com" }, { name: "" }], 1235);
  assert.deepEqual(seen.length, 3, "applying a synced copy doesn't trigger another upload");
  assert.deepEqual(st.memory, ["from the other PC"]);
  assert.deepEqual(st.people.map((p) => p.name), ["Darshil"]);
  assert.equal(st.stamp("memory"), 1234);
  const snap = sync.snapshot(st);
  assert.equal(snap.settings.data.mode, "handsfree");
  assert.equal("aiProvider" in snap.settings.data, false, "keys and per-PC settings never leave");
  fs.rmSync(dir, { recursive: true, force: true });
});

// ------------------------------------------------------------------ the calendar skill through the API
const { calendarByApi, calendarApi } = require("../src/engine/skill-runner");
function fakeAg({ yes = true, settings = {} } = {}) {
  const seen = { confirms: [], answers: [], added: [] };
  const google = {
    signedIn: true, canCalendar: true,
    addEvent: async (a, o) => { seen.added.push({ a, o }); return { htmlLink: "https://calendar.google.com/x" }; },
    listEvents: async () => [{ summary: "Standup", start: { dateTime: "2026-12-21T09:00:00" }, end: { dateTime: "2026-12-21T09:15:00" } }],
  };
  const ag = {
    google, settings, task: { facts: {} }, controller: { signal: { aborted: false } }, check() {}, trace() {},
    ui: { buddy() {}, status() {}, answer: (x) => seen.answers.push(x) },
    confirm: async (req) => { seen.confirms.push(req); return yes; },
  };
  return { ag, seen };
}

test("calendar skill: adds to your own calendar without asking, asks before inviting anyone", async () => {
  let { ag, seen } = fakeAg();
  let r = await calendarByApi(ag, ag.google, { action: "create", title: "Gym", date: "2026-12-21", start: "07:00" });
  assert.equal(seen.confirms.length, 0);
  assert.match(r.final.summary, /Added “Gym” to your Google Calendar: Mon 21 Dec, 07:00–08:00/);
  assert.equal(seen.added[0].o.notify, false);

  ({ ag, seen } = fakeAg({ yes: false }));
  r = await calendarByApi(ag, ag.google, { action: "create", title: "Review", date: "2026-12-21", start: "11:00", guests: "rahul@x.com" });
  assert.equal(seen.confirms[0].kind, "send");
  assert.equal(seen.added.length, 0, "said no: nothing added, nobody emailed");
  assert.equal(r.declined, true);

  ({ ag, seen } = fakeAg({ yes: true }));
  await calendarByApi(ag, ag.google, { action: "create", title: "Review", date: "2026-12-21", start: "11:00", guests: "rahul@x.com" });
  assert.equal(seen.added[0].o.notify, true);
});

test("calendar skill: reading the day shows the events, and the switch in Settings is respected", async () => {
  const { ag, seen } = fakeAg();
  const r = await calendarByApi(ag, ag.google, { action: "day", date: "2026-12-21" });
  assert.match(seen.answers[0].text, /09:00–09:15  Standup/);
  assert.match(r.final.summary, /1 event/);
  assert.equal(calendarApi(ag), ag.google);
  assert.equal(calendarApi({ ...ag, settings: { googleCalendar: false } }), null);
  assert.equal(calendarApi({ ...ag, google: { ...ag.google, canCalendar: false } }), null);
});

// ------------------------------------------------------------------ Google Drive (files Jonathan made)
const { driveByApi, driveApi, uploadable } = require("../src/engine/skill-runner");
function fakeDrive() {
  const files = []; // { id, name, mimeType, parents, trashed, text, shared: [] }
  let n = 0;
  const res = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k.toLowerCase()] || null }, json: async () => body, text: async () => JSON.stringify(body) });
  const view = (f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, parents: f.parents, modifiedTime: "2026-12-20T10:00:00Z", webViewLink: "https://drive.google.com/file/d/" + f.id, size: String(f.size || 0) });
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === "upload.example") { // resumable session: the file's bytes
      const f = files.find((x) => x.id === u.pathname.slice(1));
      f.size = init.body.length; f.mime = init.headers["Content-Type"];
      return res(200, view(f));
    }
    if (u.pathname === "/drive/v3/files" && init.method === "GET") {
      const q = u.searchParams.get("q");
      const name = (q.match(/name contains '((?:[^'\\]|\\.)*)'/) || [])[1];
      return res(200, { files: files.filter((f) => !f.trashed && (!name || f.name.toLowerCase().includes(name.toLowerCase())) && (!/mimeType='application\/vnd.google-apps.folder'/.test(q) || f.mimeType === g.FOLDER)).map(view) });
    }
    if (u.pathname === "/drive/v3/files" && init.method === "POST") {
      const b = JSON.parse(init.body); const f = { id: "f" + ++n, ...b }; files.push(f); return res(200, view(f));
    }
    if (u.pathname === "/upload/drive/v3/files" && u.searchParams.get("uploadType") === "resumable") {
      const b = JSON.parse(init.body); const f = { id: "f" + ++n, ...b }; files.push(f);
      return res(200, {}, { location: "https://upload.example/" + f.id });
    }
    if (u.pathname === "/upload/drive/v3/files" && u.searchParams.get("uploadType") === "multipart") {
      const parts = String(init.body).split("\r\n\r\n");
      const meta = JSON.parse(parts[1].split("\r\n--")[0]);
      const f = { id: "f" + ++n, ...meta, text: parts[2].split("\r\n--")[0] }; files.push(f); return res(200, view(f));
    }
    const m = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)(\/permissions)?$/);
    if (m) {
      const f = files.find((x) => x.id === m[1]);
      if (m[2]) { f.shared = [...(f.shared || []), JSON.parse(init.body)]; return res(200, { id: "p1" }); }
      Object.assign(f, JSON.parse(init.body || "{}"));
      if (u.searchParams.get("addParents")) f.parents = [u.searchParams.get("addParents")];
      return res(200, view(f));
    }
    return res(404, { error: { message: "unknown " + u.pathname } });
  };
  const tokens = memTokens();
  tokens.save({ refresh: "R", access: "A", expires: Date.now() + 3600e3, scopes: [...g.SCOPES.base, ...g.SCOPES.drive], email: "me@example.com" });
  const account = new g.GoogleAccount({ config: { clientId: "cid" }, tokens, fetchFn, open() {} });
  return { account, files };
}
function driveAg(account, { yes = true } = {}) {
  const seen = { confirms: [], answers: [] };
  const ag = {
    google: account, settings: {}, task: { facts: {} }, controller: { signal: { aborted: false } }, check() {}, trace() {},
    ui: { buddy() {}, status() {}, say() {}, answer: (x) => seen.answers.push(x) },
    confirm: async (req) => { seen.confirms.push(req); return yes; }, askUser: async () => null,
  };
  return { ag, seen };
}
function withHome(fn) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jon-home-"));
    const old = process.env.USERPROFILE;
    process.env.USERPROFILE = dir;
    try { await fn(dir); } finally { process.env.USERPROFILE = old; fs.rmSync(dir, { recursive: true, force: true }); }
  };
}

test("drive: upload puts a file from your folders into Drive's Jonathan folder", withHome(async (home) => {
  const d = fakeDrive();
  const { ag } = driveAg(d.account);
  fs.writeFileSync(path.join(home, "Resume.pdf"), Buffer.alloc(2048, 1));
  const r = await driveByApi(ag, d.account, { action: "upload", name: path.join(home, "Resume.pdf") });
  assert.match(r.final.summary, /Uploaded Resume\.pdf to your Drive \(Jonathan folder\)/);
  const folder = d.files.find((f) => f.mimeType === g.FOLDER);
  const file = d.files.find((f) => f.name === "Resume.pdf");
  assert.equal(folder.name, "Jonathan");
  assert.deepEqual(file.parents, [folder.id]);
  assert.equal(file.size, 2048);
  assert.equal(file.mime, "application/pdf");
  // A Drive folder Jonathan can't see: it still uploads, into the Jonathan folder, and says so.
  const r2 = await driveByApi(ag, d.account, { action: "upload", name: path.join(home, "Resume.pdf"), to: "College" });
  assert.match(r2.final.summary, /only see Drive folders I made/);
  assert.equal(d.files.filter((f) => f.mimeType === g.FOLDER).length, 1, "the Jonathan folder is reused, not made twice");
}));

test("drive: never uploads app data, hidden folders, or key files", withHome(async (home) => {
  assert.equal(uploadable(path.join(home, "Documents", "notes.txt")), true);
  assert.equal(uploadable(path.join(home, ".ssh", "config")), false);
  assert.equal(uploadable(path.join(home, "Desktop", "id_rsa")), false);
  assert.equal(uploadable(path.join(home, "Desktop", "prod.env")), false);
  assert.equal(uploadable(path.join(home, "AppData", "Roaming", "Jonathan", "key.bin")), false);
  assert.equal(uploadable("C:\\Windows\\System32\\config\\SAM"), false);
}));

test("drive: makes Google Docs, renames and moves Jonathan's files", async () => {
  const d = fakeDrive();
  const { ag } = driveAg(d.account);
  let r = await driveByApi(ag, d.account, { action: "create_doc", title: "Trip plan", text: "Day 1: Goa" });
  assert.match(r.final.summary, /Made the Google Doc “Trip plan”/);
  const doc = d.files.find((f) => f.name === "Trip plan");
  assert.equal(doc.mimeType, "application/vnd.google-apps.document");
  assert.equal(doc.text, "Day 1: Goa");
  r = await driveByApi(ag, d.account, { action: "rename", name: "trip plan", new_name: "Goa trip" });
  assert.match(r.final.summary, /Renamed Trip plan to Goa trip/);
  await d.account.driveFolder("Travel");
  r = await driveByApi(ag, d.account, { action: "move", name: "Goa trip", to: "travel" });
  assert.match(r.final.summary, /Moved Goa trip to Travel/);
});

test("drive: sharing and the bin always ask; a no changes nothing", async () => {
  const d = fakeDrive();
  await d.account.driveDoc("Budget", "x");
  let { ag, seen } = driveAg(d.account, { yes: false });
  let r = await driveByApi(ag, d.account, { action: "share", name: "Budget", email: "rahul@x.com", role: "edit" });
  assert.equal(seen.confirms[0].kind, "send");
  assert.equal(r.declined, true);
  assert.equal(d.files[0].shared, undefined);
  r = await driveByApi(ag, d.account, { action: "trash", name: "Budget" });
  assert.equal(seen.confirms[1].kind, "delete");
  assert.equal(seen.confirms[1].voiceOk, false, "voice can't approve the bin");
  assert.equal(d.files[0].trashed, undefined);

  ({ ag, seen } = driveAg(d.account, { yes: true }));
  await driveByApi(ag, d.account, { action: "share", name: "Budget", email: "rahul@x.com", role: "edit" });
  assert.deepEqual(d.files[0].shared, [{ type: "user", role: "writer", emailAddress: "rahul@x.com" }]);
  await driveByApi(ag, d.account, { action: "trash", name: "Budget" });
  assert.equal(d.files[0].trashed, true);
});

test("drive: a file Jonathan didn't make goes on screen, and the switch is respected", async () => {
  const d = fakeDrive();
  const { ag } = driveAg(d.account);
  assert.equal(await driveByApi(ag, d.account, { action: "rename", name: "My old notes", new_name: "x" }), null);
  assert.equal(await driveByApi(ag, d.account, { action: "find", name: "budget 2024" }), null);
  assert.equal(driveApi(ag), d.account);
  assert.equal(driveApi({ ...ag, settings: { googleDrive: false } }), null);
});
