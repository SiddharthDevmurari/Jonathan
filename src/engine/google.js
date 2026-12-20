// "Sign in with Google" for a desktop app, with no server of ours: the browser signs in on Google's own page and
// Google sends the answer back to a one-time address on this PC (loopback + PKCE, RFC 8252). The tokens stay on this
// PC, encrypted with the Windows account. Optional extras ride on the same sign-in:
//   - Calendar: add and read events through Google's API (no clicking around the Calendar website).
//   - Sync: settings, memory and people in a hidden app folder of the user's OWN Google Drive (only Jonathan can see it).
//   - Drive: upload, make Docs, move, rename, share and trash, but ONLY files Jonathan itself put in Drive
//     (Google's "drive.file" permission). The user's other Drive files are handled on screen, like a person would.
"use strict";
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CAL = "https://www.googleapis.com/calendar/v3";
const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const SYNC_FILE = "jonathan-sync.json";

const SCOPES = {
  base: ["openid", "email", "profile"],
  calendar: ["https://www.googleapis.com/auth/calendar.events"],
  sync: ["https://www.googleapis.com/auth/drive.appdata"],
  drive: ["https://www.googleapis.com/auth/drive.file"],
};
const FOLDER = "application/vnd.google-apps.folder";
const DOC = "application/vnd.google-apps.document";
const FILE_FIELDS = "id,name,mimeType,modifiedTime,webViewLink,parents,size";
const MAX_UPLOAD = 500 * 1024 * 1024;
const MIME = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", html: "text/html", zip: "application/zip",
  mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const mimeOf = (name) => MIME[String(path.extname(name)).slice(1).toLowerCase()] || "application/octet-stream";
/** A Drive search string: words in single quotes, with \ and ' escaped. */
const qstr = (v) => "'" + String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const pad = (n) => String(n).padStart(2, "0");
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A PKCE pair: the verifier stays here, Google only sees its SHA-256. */
function pkce() {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
}

function authUrl({ clientId, redirectUri, scopes, challenge, state, loginHint }) {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: scopes.join(" "),
    code_challenge: challenge, code_challenge_method: "S256", state,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true",
  });
  if (loginHint) q.set("login_hint", loginHint);
  return `${AUTH_URL}?${q}`;
}

/** The middle of an id_token, read without checking the signature: it came straight from Google's token endpoint over TLS. */
function idClaims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8")); } catch { return {}; }
}

const DONE_PAGE = (ok, text) => `<!doctype html><meta charset="utf-8"><title>Jonathan</title>
<body style="font:16px/1.5 Segoe UI,system-ui,sans-serif;background:#14150f;color:#ecede4;display:grid;place-items:center;height:100vh;margin:0">
<div style="max-width:420px;text-align:center"><h1 style="font-size:22px;color:${ok ? "#3ccf5e" : "#f2c418"}">${ok ? "You're signed in" : "Not signed in"}</h1>
<p>${text}</p></div></body>`;

/**
 * Listen once on 127.0.0.1 (a free port) for Google's redirect. Resolves with the code; rejects on a wrong state,
 * an error from Google ("access_denied" when the user cancels) or after the timeout.
 */
function catchRedirect({ state, timeoutMs = 5 * 60 * 1000, createServer = http.createServer } = {}) {
  let timer, settle;
  const code = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  code.catch(() => {}); // the caller awaits it; this only stops an "unhandled" warning if listening fails first
  const end = (fn, value) => { clearTimeout(timer); try { server.close(); } catch {} fn(value); };
  const server = createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname !== "/") { res.writeHead(404).end(); return; }
    const finish = (ok, text, value) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(DONE_PAGE(ok, text));
      end(ok ? settle.resolve : settle.reject, ok ? value : new Error(value));
    };
    if (u.searchParams.get("state") !== state) return finish(false, "This sign-in link didn't come from Jonathan. Start again from the Jonathan app.", "The sign-in answer didn't match. Try again.");
    const err = u.searchParams.get("error");
    if (err) return finish(false, "You can close this tab and try again from the Jonathan app.", err === "access_denied" ? "You cancelled the sign-in." : "Google said: " + err);
    const got = u.searchParams.get("code");
    if (!got) return finish(false, "Something was missing. Try again from the Jonathan app.", "Google sent no sign-in code.");
    finish(true, "You can close this tab and go back to Jonathan.", got);
  });
  const ready = new Promise((resolve, reject) => {
    server.on("error", (e) => { reject(e); settle.reject(e); });
    server.listen(0, "127.0.0.1", () => {
      timer = setTimeout(() => end(settle.reject, new Error("Sign-in timed out. Try again.")), timeoutMs);
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });
  return { ready, code, close: () => end(() => {}) };
}

// ------------------------------------------------------------------ calendar helpers
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const addDays = (date, n) => { const [y, m, d] = date.split("-").map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const atMin = (date, min) => `${addDays(date, Math.floor(min / 1440))}T${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}:00`;

/** The event Google gets for the calendar skill's arguments (title, date, start, end, details, location, guests). */
function eventBody(a, { timeZone, today } = {}) {
  const date = a.date && DATE.test(a.date) ? a.date : today;
  const ev = { summary: String(a.title || "").slice(0, 300) || "Event" };
  if (a.details) ev.description = String(a.details).slice(0, 8000);
  if (a.start && TIME.test(a.start)) {
    const s = toMin(a.start);
    let e = a.end && TIME.test(a.end) ? toMin(a.end) : s + 60;
    if (e <= s) e += 1440; // "22:00 to 01:00" ends the next day
    ev.start = { dateTime: atMin(date, s), timeZone };
    ev.end = { dateTime: atMin(date, e), timeZone };
  } else {
    ev.start = { date };
    ev.end = { date: addDays(date, 1) };
  }
  const loc = String(a.location || "").trim();
  if (/^google meet$/i.test(loc)) ev.conferenceData = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  else if (loc) ev.location = loc.slice(0, 500);
  const guests = guestList(a.guests);
  if (guests.length) ev.attendees = guests.map((email) => ({ email }));
  return ev;
}

function guestList(s) {
  return [...new Set(String(s || "").split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL.test(x)))].slice(0, 50);
}

/** "Mon 21 Dec, 17:00–18:00" or "Mon 21 Dec, all day" for an event from the API. */
function whenText(ev) {
  const s = ev.start || {}, e = ev.end || {};
  const day = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (s.date) { const [y, m, d] = s.date.split("-").map(Number); return `${day(new Date(y, m - 1, d))}, all day`; }
  const a = new Date(s.dateTime), b = new Date(e.dateTime || s.dateTime);
  return `${day(a)}, ${hm(a)}–${hm(b)}`;
}

// ------------------------------------------------------------------ the account
class GoogleAccount {
  /**
   * @param {object} o
   * @param {{clientId:string, clientSecret?:string}|null} o.config  the app's Desktop OAuth client
   * @param {{load():object|null, save(o:object):void, clear():void}} o.tokens  encrypted token storage
   * @param {(url:string)=>void} o.open  opens a URL in the user's browser
   */
  constructor({ config, tokens, open, fetchFn = globalThis.fetch, createServer, now = Date.now, timeZone } = {}) {
    this.config = config || null;
    this.tokens = tokens;
    this.open = open;
    this.fetch = fetchFn;
    this.createServer = createServer;
    this.now = now;
    this.timeZone = timeZone || (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "UTC"; } })();
    this.signingIn = null;
    this.cache = undefined;
  }

  get configured() { return !!(this.config && this.config.clientId); }
  data() { if (this.cache === undefined) { try { this.cache = this.tokens.load() || null; } catch { this.cache = null; } } return this.cache; }
  save(d) { this.cache = d; this.tokens.save(d); }
  has(list) { const d = this.data(); return !!(d && d.refresh && list.every((s) => (d.scopes || []).includes(s))); }
  get signedIn() { const d = this.data(); return !!(d && d.refresh); }
  get canCalendar() { return this.has(SCOPES.calendar); }
  get canSync() { return this.has(SCOPES.sync); }
  get canDrive() { return this.has(SCOPES.drive); }

  status() {
    const d = this.data() || {};
    return { configured: this.configured, signedIn: this.signedIn, signingIn: !!this.signingIn, email: d.email || "", name: d.name || "", calendar: this.canCalendar, sync: this.canSync, drive: this.canDrive };
  }

  /** Open Google's sign-in page in the browser and wait for the answer. Asks only for the extras chosen. */
  signIn({ calendar = true, sync = true, drive = false } = {}) {
    if (!this.configured) return Promise.reject(new Error("Google sign-in isn't set up in this copy of Jonathan."));
    if (this.signingIn) return this.signingIn;
    const keep = this.data() || {};
    const scopes = [...SCOPES.base, ...(calendar || this.canCalendar ? SCOPES.calendar : []), ...(sync || this.canSync ? SCOPES.sync : []), ...(drive || this.canDrive ? SCOPES.drive : [])];
    const { verifier, challenge } = pkce();
    const state = b64url(crypto.randomBytes(16));
    const rd = catchRedirect({ state, createServer: this.createServer });
    this.signingIn = (async () => {
      try {
        const redirectUri = await rd.ready;
        this.open(authUrl({ clientId: this.config.clientId, redirectUri, scopes, challenge, state, loginHint: keep.email }));
        const code = await rd.code;
        const t = await this.tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier });
        const who = idClaims(t.id_token);
        const d = {
          refresh: t.refresh_token || keep.refresh, access: t.access_token, expires: this.now() + (Number(t.expires_in) || 3600) * 1000,
          scopes: String(t.scope || "").split(/\s+/).filter(Boolean), email: who.email || keep.email || "", name: who.name || who.given_name || keep.name || "",
        };
        if (!d.refresh) throw new Error("Google didn't give Jonathan a lasting sign-in. Try again.");
        this.save(d);
        return this.status();
      } finally {
        rd.close();
        this.signingIn = null;
      }
    })();
    return this.signingIn;
  }

  async tokenCall(params) {
    const body = new URLSearchParams({ client_id: this.config.clientId, ...params });
    if (this.config.clientSecret) body.set("client_secret", this.config.clientSecret); // Google's Desktop clients still ask for it; it isn't a secret
    const r = await this.fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error === "invalid_grant" ? "Your Google sign-in has ended. Sign in again." : "Google sign-in failed: " + (j.error_description || j.error || r.status));
      e.code = j.error;
      throw e;
    }
    return j;
  }

  /** A fresh access token (refreshed a minute before it runs out). */
  async accessToken() {
    const d = this.data();
    if (!d || !d.refresh) throw new Error("Not signed in to Google.");
    if (d.access && d.expires - 60000 > this.now()) return d.access;
    try {
      const t = await this.tokenCall({ grant_type: "refresh_token", refresh_token: d.refresh });
      this.save({ ...d, access: t.access_token, expires: this.now() + (Number(t.expires_in) || 3600) * 1000, scopes: t.scope ? String(t.scope).split(/\s+/) : d.scopes });
      return t.access_token;
    } catch (e) {
      if (e.code === "invalid_grant") this.forget(); // revoked or expired: show "signed out" instead of failing forever
      throw e;
    }
  }

  /** fetch with the sign-in attached; a 401 refreshes the token once and tries again. */
  async authed(url, init = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.accessToken();
      const r = await this.fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
      if (r.status === 401 && attempt === 0) { const d = this.data(); if (d) this.save({ ...d, expires: 0 }); continue; }
      return r;
    }
    throw new Error("Google sign-in needs renewing. Sign in again.");
  }

  async api(method, url, { body, raw, headers = {} } = {}) {
    const r = await this.authed(url, {
      method, headers: { ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    return readJson(r);
  }

  forget() { this.cache = null; try { this.tokens.clear(); } catch {} }

  /** Sign out: tell Google to drop Jonathan's access, then forget the tokens on this PC. */
  async signOut() {
    const d = this.data();
    this.forget();
    if (d && (d.refresh || d.access)) {
      try { await this.fetch(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: d.refresh || d.access }).toString() }); } catch { /* offline: the token is gone from this PC anyway */ }
    }
  }

  // ---------------------------------------------------------------- Calendar
  today() { const d = new Date(this.now()); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

  /** Add one event to the main calendar. Guests get an invitation email only with notify. */
  async addEvent(a, { notify = false } = {}) {
    const ev = eventBody(a, { timeZone: this.timeZone, today: this.today() });
    const q = new URLSearchParams({ sendUpdates: notify && ev.attendees ? "all" : "none" });
    if (ev.conferenceData) q.set("conferenceDataVersion", "1");
    return this.api("POST", `${CAL}/calendars/primary/events?${q}`, { body: ev });
  }

  /** Events between two local dates (inclusive), or matching words. */
  async listEvents({ from, to, q, max = 50 } = {}) {
    const start = from || this.today(), end = to || start;
    const [y1, m1, d1] = start.split("-").map(Number), [y2, m2, d2] = end.split("-").map(Number);
    const p = new URLSearchParams({
      timeMin: new Date(y1, m1 - 1, d1).toISOString(), timeMax: new Date(y2, m2 - 1, d2 + 1).toISOString(),
      singleEvents: "true", orderBy: "startTime", maxResults: String(Math.min(250, max)),
    });
    if (q) p.set("q", String(q).slice(0, 200));
    const j = await this.api("GET", `${CAL}/calendars/primary/events?${p}`);
    return ((j && j.items) || []).filter((e) => e.status !== "cancelled");
  }

  // ---------------------------------------------------------------- Drive app folder (sync)
  async syncFileId() {
    const p = new URLSearchParams({ spaces: "appDataFolder", q: `name='${SYNC_FILE}' and trashed=false`, fields: "files(id,modifiedTime)", pageSize: "10" });
    const j = await this.api("GET", `${DRIVE}/files?${p}`);
    const f = ((j && j.files) || [])[0];
    return f ? f.id : null;
  }

  /** The synced data from the user's Drive, or null if there is none yet. */
  async readSync() {
    const id = await this.syncFileId();
    if (!id) return null;
    const j = await this.api("GET", `${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);
    return j && typeof j === "object" ? j : null;
  }

  async writeSync(obj) {
    const json = JSON.stringify(obj);
    const id = await this.syncFileId();
    if (id) return this.api("PATCH", `${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, { body: json, raw: true, headers: { "Content-Type": "application/json" } });
    const boundary = "jonathan" + crypto.randomBytes(8).toString("hex");
    const meta = JSON.stringify({ name: SYNC_FILE, parents: ["appDataFolder"], mimeType: "application/json" });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
    return this.api("POST", `${UPLOAD}/files?uploadType=multipart&fields=id`, { body, raw: true, headers: { "Content-Type": `multipart/related; boundary=${boundary}` } });
  }

  // ---------------------------------------------------------------- Drive (only files Jonathan put there)
  /** Files and folders Jonathan can see (the ones it created), newest first. */
  async driveList({ name, folderId, folders, max = 50 } = {}) {
    const q = ["trashed=false"];
    if (name) q.push(`name contains ${qstr(String(name).slice(0, 100))}`);
    if (folderId) q.push(`${qstr(folderId)} in parents`);
    if (folders === true) q.push(`mimeType=${qstr(FOLDER)}`);
    if (folders === false) q.push(`mimeType!=${qstr(FOLDER)}`);
    const p = new URLSearchParams({ q: q.join(" and "), fields: `files(${FILE_FIELDS})`, orderBy: "modifiedTime desc", pageSize: String(Math.min(100, max)) });
    const j = await this.api("GET", `${DRIVE}/files?${p}`);
    return (j && j.files) || [];
  }

  async driveFolder(name, parent) {
    return this.api("POST", `${DRIVE}/files?fields=${FILE_FIELDS}`, { body: { name: String(name).slice(0, 200), mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) } });
  }

  /** The "Jonathan" folder in My Drive (made the first time it's needed). */
  async jonathanFolder() {
    if (this.folderId) return this.folderId;
    const found = (await this.driveList({ name: "Jonathan", folders: true })).find((f) => f.name === "Jonathan");
    this.folderId = (found || (await this.driveFolder("Jonathan"))).id;
    return this.folderId;
  }

  /** Upload a file from this PC (resumable, so big files work too). */
  async driveUpload(localPath, { name, parent } = {}) {
    const size = fs.statSync(localPath).size;
    if (size > MAX_UPLOAD) throw Object.assign(new Error(`That file is ${Math.round(size / 1048576)} MB; I upload up to 500 MB.`), { local: true });
    const fileName = String(name || path.basename(localPath)).slice(0, 200);
    const start = await this.authed(`${UPLOAD}/files?uploadType=resumable&fields=${FILE_FIELDS}`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mimeOf(fileName), "X-Upload-Content-Length": String(size) },
      body: JSON.stringify({ name: fileName, ...(parent ? { parents: [parent] } : {}) }),
    });
    if (!start.ok) await readJson(start);
    const where = start.headers.get("location");
    if (!where || !where.startsWith("https://")) throw new Error("Google Drive didn't accept the upload.");
    const r = await this.fetch(where, { method: "PUT", headers: { "Content-Type": mimeOf(fileName) }, body: fs.readFileSync(localPath) });
    return readJson(r);
  }

  /** A new Google Doc with this text. */
  async driveDoc(title, text, parent) {
    const boundary = "jonathan" + crypto.randomBytes(8).toString("hex");
    const meta = JSON.stringify({ name: String(title || "Untitled").slice(0, 200), mimeType: DOC, ...(parent ? { parents: [parent] } : {}) });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${String(text || "")}\r\n--${boundary}--`;
    return this.api("POST", `${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, { body, raw: true, headers: { "Content-Type": `multipart/related; boundary=${boundary}` } });
  }

  /** Replace the text of a Google Doc (or text file) Jonathan made. */
  async driveWriteText(fileId, text) {
    return this.api("PATCH", `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${FILE_FIELDS}`, { body: String(text || ""), raw: true, headers: { "Content-Type": "text/plain; charset=UTF-8" } });
  }

  async driveRename(fileId, name) {
    return this.api("PATCH", `${DRIVE}/files/${encodeURIComponent(fileId)}?fields=${FILE_FIELDS}`, { body: { name: String(name).slice(0, 200) } });
  }

  async driveMove(file, folderId) {
    const p = new URLSearchParams({ addParents: folderId, fields: FILE_FIELDS });
    if ((file.parents || []).length) p.set("removeParents", file.parents.join(","));
    return this.api("PATCH", `${DRIVE}/files/${encodeURIComponent(file.id)}?${p}`, { body: {} });
  }

  /** To the Drive bin (the user can restore it for 30 days). */
  async driveTrash(fileId) {
    return this.api("PATCH", `${DRIVE}/files/${encodeURIComponent(fileId)}?fields=id,name,trashed`, { body: { trashed: true } });
  }

  /** Share with one person; Google emails them a link. */
  async driveShare(fileId, email, role = "reader") {
    const p = new URLSearchParams({ sendNotificationEmail: "true", fields: "id,role" });
    return this.api("POST", `${DRIVE}/files/${encodeURIComponent(fileId)}/permissions?${p}`, { body: { type: "user", role: role === "writer" ? "writer" : "reader", emailAddress: email } });
  }
}

async function readJson(r) {
  if (r.status === 204) return null;
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { j = text; }
  if (!r.ok) {
    const msg = (j && j.error && (j.error.message || j.error)) || `HTTP ${r.status}`;
    const e = new Error(r.status === 403 ? `Google refused: ${msg}` : r.status === 404 ? "Google Drive can't find that file." : `Google: ${msg}`);
    e.status = r.status;
    throw e;
  }
  return j;
}

/** Google's downloaded client file ({"installed": {...}}) or a plain {client_id, client_secret}. */
function parseClient(json) {
  const c = (json && (json.installed || json.web)) || json || {};
  return c.client_id ? { clientId: String(c.client_id), clientSecret: String(c.client_secret || "") } : null;
}

module.exports = { GoogleAccount, SCOPES, mimeOf, FOLDER, pkce, authUrl, idClaims, catchRedirect, eventBody, guestList, whenText, parseClient, SYNC_FILE };
