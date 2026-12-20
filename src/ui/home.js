// Jonathan home window: Home, Learn, People & memory, AI & keys, Voice, Safety, Activity.
// Everything the model or the user typed is put on the page with textContent (never innerHTML).
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ tiny DOM helper
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v; // only ever our own constant SVG icons
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const I = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  learn: '<path d="M2 7l10-4 10 4-10 4z"/><path d="M6 9v5c0 1.7 2.7 3 6 3s6-1.3 6-3V9"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.9 2.6 2.6 3 5.2"/>',
  ai: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h6v6H9z"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>',
  voice: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
  safety: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  dry: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  chat: '<path d="M4 20l1.5-4A8 8 0 1 1 9 19.5z"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M9 12h6M9 16h4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  music: '<circle cx="7" cy="18" r="3"/><circle cx="18" cy="16" r="3"/><path d="M10 18V5l11-2v13"/>',
  todo: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5M12 15.8v.2"/>',
  card: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M7.5 9.5h9M7.5 13h9M7.5 16.5h5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  file: '<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.2 4.2-6.5 8-6.5s7 2.3 8 6.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};
const icon = (n) => h("span", { html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${I[n]}</svg>`, style: null }).firstChild;

let S = null;             // app state from main (settings, ai, people, memory…)
let page = "home";
let live = { busy: false, text: "" };
let activity = null;      // cached activity list
const toast = (t) => { const el = $("toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600); };

// ------------------------------------------------------------------ navigation (sidebar like Claude Desktop)
const PAGES = [
  { id: "learn", label: "What I can do", icon: "learn" },
  { id: "people", label: "People & memory", icon: "people" },
  { id: "activity", label: "Activity", icon: "activity" },
];
const SETTINGS = [
  { id: "account", label: "Google account", icon: "user" },
  { id: "ai", label: "AI & keys", icon: "ai" },
  { id: "voice", label: "Voice", icon: "voice" },
  { id: "safety", label: "Safety & privacy", icon: "safety" },
];
const TITLES = { home: "New task", learn: "What I can do", people: "People & memory", activity: "Activity", account: "Google account", ai: "AI & keys", voice: "Voice", safety: "Safety & privacy" };
const shut = { settings: false, recent: false };
const chev = () => h("span", { html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>' }).firstChild;
function renderNav() {
  const nav = $("nav");
  nav.textContent = "";
  const item = (p, extra) => h("button", { class: "nav-i" + (page === p.id ? " on" : "") + (extra || ""), "aria-current": page === p.id ? "page" : null, onclick: () => go(p.id) },
    icon(p.icon), h("span", { text: p.label }), p.id === "ai" && S && !S.ai.list.some((x) => x.hasKey) ? h("i", { class: "dot", title: "Needs a key" }) : null);
  nav.append(item({ id: "home", label: "New task", icon: "plus" }, " new"));
  PAGES.forEach((p) => nav.append(item(p)));
  const head = (key, label) => h("button", { class: "nav-h" + (shut[key] ? " shut" : ""), "aria-expanded": String(!shut[key]), onclick: () => { shut[key] = !shut[key]; renderNav(); } }, label, chev());
  nav.append(head("settings", "Settings"));
  if (!shut.settings) SETTINGS.forEach((p) => nav.append(item(p)));
  const recent = (activity || []).slice(0, 12);
  if (recent.length) {
    nav.append(head("recent", "Recent"));
    if (!shut.recent) recent.forEach((t) => nav.append(h("button", { class: "nav-r", title: t.text, onclick: () => go("activity") },
      h("i", { class: t.dryRun ? "dry" : t.ok === false ? "no" : "" }), h("span", { text: t.text || "(no text)" }))));
  }
}
// Back / forward like a browser, within the app.
const hist = { list: ["home"], at: 0 };
function go(id, { fromHistory = false } = {}) {
  if (!fromHistory && id !== page) { hist.list = hist.list.slice(0, hist.at + 1).concat(id); hist.at = hist.list.length - 1; }
  page = id; renderNav(); render(); $("main").scrollTop = 0;
  $("tbTitle").textContent = TITLES[id] || "Jonathan";
  $("tbBack").disabled = hist.at <= 0; $("tbFwd").disabled = hist.at >= hist.list.length - 1;
}
$("tbBack").onclick = () => { if (hist.at > 0) go(hist.list[--hist.at], { fromHistory: true }); };
$("tbFwd").onclick = () => { if (hist.at < hist.list.length - 1) go(hist.list[++hist.at], { fromHistory: true }); };
$("tbSide").onclick = () => $("app").classList.toggle("collapsed");

function render() {
  if (!S) return;
  const main = $("main");
  main.textContent = "";
  main.append(({ home: pHome, learn: pLearn, people: pPeople, account: pAccount, ai: pAi, voice: pVoice, safety: pSafety, activity: pActivity }[page] || pHome)());
}

const pageHead = (title, text) => h("div", { class: "page-h" }, h("h1", { text: title }), text ? h("p", { text }) : null);
const tog = (key, on) => h("div", { class: "tog" + (on ? " on" : ""), role: "switch", "aria-checked": String(!!on), tabindex: "0",
  onclick: () => J.invoke("settings", { [key]: !S.settings[key] }), onkeydown: (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); J.invoke("settings", { [key]: !S.settings[key] }); } } });
const row = (title, sub, control) => h("div", { class: "row" }, h("div", { class: "t" }, h("b", { text: title }), sub ? h("span", { text: sub }) : null), control);
const seg = (key, opts) => h("div", { class: "seg", role: "radiogroup" }, ...opts.map(([v, t]) => h("button", { class: S.settings[key] === v ? "on" : "", role: "radio", "aria-checked": String(S.settings[key] === v), text: t, onclick: () => J.invoke("settings", { [key]: v }) })));

// ------------------------------------------------------------------ Home
function greeting() { const hr = new Date().getHours(); return hr < 5 ? "Still up? What's next" : hr < 12 ? "Morning! What's first" : hr < 17 ? "What's up next" : "Evening! What's next"; }
function setupSteps() {
  const ai = S.ai.list, used = (activity || []).length > 0;
  return [
    { done: ai.some((x) => x.hasKey), title: "Add an AI key", sub: "A free Gemini key is all you need. Takes a minute.", act: ["Add key", () => go("ai")] },
    { done: S.people.length > 0, title: "Tell me who people are", sub: "So “email Darshil” always goes to the right Darshil.", act: ["Add a person", () => { go("people"); editPerson(null); }] },
    { done: !!S.settings.disclosureSeen, title: "Know what leaves your PC", sub: "Screenshots go to your AI only while I'm working.", act: ["Read it", () => { J.invoke("disclosure-ok"); go("safety"); }] },
    { done: used, title: "Try your first command", sub: "In practice mode: I point at things but click nothing.", act: ["Try it", () => tryIt("open Notepad")] },
  ];
}
function pHome() {
  const steps = setupSteps().filter((x) => !x.done);
  const ai = S.ai.list.find((x) => x.id === S.ai.using) || S.ai.list[0];
  const ta = h("textarea", { rows: "2", placeholder: "Describe a task or ask a question", "aria-label": "Ask Jonathan" });
  const send = h("button", { class: "send", title: "Send (Enter)", "aria-label": "Send", disabled: true, html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>' });
  const fire = () => { const t = ta.value.trim(); if (!t) return; run(t); ta.value = ""; send.disabled = true; ta.style.height = ""; };
  ta.addEventListener("input", () => { send.disabled = !ta.value.trim(); ta.style.height = "auto"; ta.style.height = Math.min(200, ta.scrollHeight) + "px"; });
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); fire(); } });
  send.onclick = fire;
  const ic = (name) => icon(name);
  const modeLabel = { careful: "Ask before risky steps", handsfree: "Hands-free", everything: "Ask before every step" }[S.settings.mode];
  const model = ai.id === "gemini" ? "Gemini" : ai.name;
  const modelSub = ai.id === "gemini" ? (S.settings.models || [])[0] || "" : ai.model || "";
  const sugg = [["apps", "open Notepad and write my to-do list"], ["mail", "what should I prioritize right now?"], ["music", "play Hey Jude on Spotify"]];
  setTimeout(() => ta.focus(), 30);
  return h("div", { class: "page home" },
    h("div", { class: "hello" }, h("img", { class: "mascot", src: "../../assets/logo.png", alt: "", width: "44", height: "44" }), h("h1", { text: greeting() + "?" })),
    h("div", { class: "composer" }, ta,
      h("div", { class: "cbar" },
        h("button", { class: "cicon", title: "Try in practice mode (clicks nothing)", "aria-label": "Try in practice mode", onclick: () => { const t = ta.value.trim(); if (t) { tryIt(t); ta.value = ""; } else toast("Type something first, then I'll show you what I'd do."); } }, ic("eye")),
        h("span", { class: "grow" }),
        h("button", { class: "cicon", title: "Talk (" + (S.hotkeys.talk || "Ctrl+Space") + ")", "aria-label": "Talk", onclick: () => J.invoke("talk") }, ic("voice")),
        send)),
    h("div", { class: "pickers" },
      h("button", { class: "pick", onclick: () => go("safety") }, ic("safety"), modeLabel, chev()),
      S.settings.dryRun ? h("button", { class: "pick warn", onclick: () => go("safety") }, ic("eye"), "Practice mode is on") : null,
      h("span", { class: "grow" }),
      h("button", { class: "pick" + (ai.hasKey ? "" : " warn"), onclick: () => go("ai") }, ai.hasKey ? model : "No AI key", ai.hasKey && modelSub ? h("em", { text: modelSub }) : null, chev())),
    h("div", { class: "below" },
      ...steps.map((x) => h("button", { class: "line", onclick: x.act[1] }, ic("todo"), h("span", {}, h("b", { text: "Set up " }), x.title))),
      ...sugg.slice(0, Math.max(1, 4 - steps.length)).map(([i, t]) => h("button", { class: "line", onclick: () => { ta.value = t; ta.dispatchEvent(new Event("input")); ta.focus(); } }, ic(i), h("span", {}, h("b", { class: "g", text: "Try " }), t)))),
  );
}
function afterHome() {}

// ------------------------------------------------------------------ Learn
const FEATURES = [
  { icon: "apps", c: "", t: "Open anything", d: "Any installed app, folder, file or website, by name. Fuzzy names work.", say: ["open my asus", "open Downloads", "open youtube.com"] },
  { icon: "mail", c: "o", t: "Gmail", d: "Drafts with subject and body written for you. Sends only after you say yes.", say: ["email Darshil that the meeting is at 5", "what should I prioritize right now?", "summarise my top 5 emails"] },
  { icon: "chat", c: "", t: "WhatsApp", d: "Finds the chat, types the message, and checks it's the right person before sending.", say: ["WhatsApp kholo aur Rahul ko hi bhejo", "send Darshil 'running late'"] },
  { icon: "music", c: "o", t: "Music & videos", d: "Plays on Spotify if it's installed, otherwise YouTube. Ask for picks and choose.", say: ["play Hey Jude", "what Beatles song should I listen to?", "search YouTube for lofi beats"] },
  { icon: "card", c: "y", t: "Answers on screen", d: "Reads the page or your inbox and shows a clear answer card. Clicks nothing.", say: ["explain this page", "what does this error mean?"] },
  { icon: "note", c: "", t: "Write & edit", d: "Types in Notepad, Word, VS Code… or rewrites the text you have open.", say: ["write a leave letter in Notepad", "make this text more polite"] },
  { icon: "file", c: "y", t: "Files & settings", d: "Finds files, changes Windows settings like sleep time or Bluetooth.", say: ["find my SAS notes pdf", "set screen off to 5 minutes"] },
  { icon: "brain", c: "o", t: "Memory", d: "Remembers people and facts you tell him, and follow-ups like “usko bhi bhejo”.", say: ["remember that Rahul means Rahul Sharma", "send him the same message"] },
];
function pLearn() {
  return h("div", { class: "page" },
    pageHead("What I can do", "Hover an example and click it to try it in practice mode: I'll show you where I'd click and type, without really doing it. English, Hindi and Hinglish all work."),
    h("div", { class: "flist" }, ...FEATURES.map((f) => h("div", { class: "frow" },
      h("div", { class: "fhead" }, h("span", { class: "fico " + f.c }, icon(f.icon)), h("div", {}, h("h3", { text: f.t }), h("p", { text: f.d }))),
      h("div", { class: "say" }, ...f.say.map((s) => h("button", { onclick: () => tryIt(s), title: "Try it in practice mode" }, h("span", { text: "“" + s + "”" }), h("em", { text: "Try it" }))))))),
    h("h2", { text: "Shortcuts" }),
    h("div", { class: "card keys" },
      h("kbd", { text: S.hotkeys.bar || "not set" }), h("span", { text: "Open the ask bar, anywhere" }),
      h("kbd", { text: S.hotkeys.talk || "not set" }), h("span", { text: "Talk: speak a command" }),
      h("kbd", { text: "Esc" }), h("span", { text: "Stop whatever I'm doing, right now" }),
      h("kbd", { text: "Mouse" }), h("span", { text: "Move it to take over: I pause as soon as you do" })),
    h("h2", { text: "Good to know" }),
    h("div", { class: "card" },
      row("I ask before anything you can't undo", "Sending, paying, deleting, posting, installing. You can change how careful I am in Safety.", null),
      row("Say it like you'd say it to a friend", "“Darshil ko bolo kal milte hain” works. If something's unclear, I ask instead of guessing.", null),
      row("Teach me once, I'll remember", "Add people in People & memory so names never get mixed up.", h("button", { class: "btn small", text: "Open", onclick: () => go("people") }))),
  );
}

// ------------------------------------------------------------------ People & memory
const COLORS = ["#3ccf5e", "#f2c418", "#fa7412", "#7fd1b9", "#c9a7ff", "#ff8fa3", "#8ab4ff"];
const colorOf = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (n) => String(n).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase();
function pPeople() {
  const people = S.people;
  const memInput = h("input", { class: "inp", placeholder: "Something to remember, e.g. “sign my emails as Sid”", onkeydown: (e) => { if (e.key === "Enter") addMem(); } });
  const addMem = async () => { const t = memInput.value.trim(); if (!t) return; await J.invoke("memory-edit", -1, t); memInput.value = ""; toast("Remembered."); };
  return h("div", { class: "page" },
    pageHead("People & memory", "Teach me once and I won't guess again. These rules come first, every time."),
    h("div", { class: "explain" },
      h("p", {}, "Add a person with the names you use for them. Then ", h("code", { text: "email rahul" }), " always goes to ", h("code", { text: "rahul@example.com" }),
        ", and ", h("code", { text: "WhatsApp Rahul" }), " always opens the chat you picked: no list to choose from, no wrong Rahul.")),
    h("h2", {}, "People", h("small", { text: people.length ? `${people.length} saved` : "" }), h("span", { class: "grow" }), h("button", { class: "btn small", onclick: () => editPerson(null) }, "Add person")),
    h("div", { class: "plist" }, people.length ? people.map(personRow) : h("div", { class: "empty", text: "No one yet. Add the people you message or email most." })),
    h("h2", {}, "Things I remember", h("small", { text: "facts, habits and preferences" })),
    h("div", { class: "btnrow mt-s" }, memInput, h("button", { class: "btn go", text: "Add", onclick: addMem })),
    h("div", { class: "memlist mt" }, S.memory.length ? S.memory.map(memRow) : h("div", { class: "empty", text: "Nothing yet. You can also just say “remember that…”." })),
  );
}
function personRow(p) {
  const said = [p.name, ...(p.calls || [])];
  const a = h("div", { class: "avatar", text: initials(p.name) }); a.style.background = colorOf(p.name);
  return h("div", { class: "prow" },
    a, h("div", { class: "t" }, h("b", { text: p.name }), h("div", { class: "says", text: "When you say " + said.map((x) => "“" + x + "”").join(", ") }),
      h("div", { class: "facts" },
        p.email ? h("span", { class: "fact" }, icon("mail"), h("span", { text: p.email })) : null,
        p.whatsapp ? h("span", { class: "fact" }, icon("chat"), h("span", { text: p.whatsapp })) : null,
        p.phone ? h("span", { class: "fact" }, icon("phone"), h("span", { text: p.phone })) : null,
        p.note ? h("span", { class: "fact" }, icon("note"), h("span", { text: p.note })) : null)),
    h("button", { class: "btn small", onclick: () => editPerson(p), "aria-label": "Edit " + p.name }, "Edit"));
}
function memRow(text, i) {
  const r = h("div", { class: "mem" });
  const show = () => {
    r.textContent = "";
    r.append(h("div", { class: "txt", text }),
      h("button", { class: "mini", title: "Edit", "aria-label": "Edit", onclick: edit }, icon("edit")),
      h("button", { class: "mini del", title: "Forget", "aria-label": "Forget", onclick: async () => { await J.invoke("forget", i); toast("Forgotten."); } }, icon("trash")));
  };
  const edit = () => {
    const inp = h("input", { class: "inp", value: text });
    const save = async () => { await J.invoke("memory-edit", i, inp.value); toast("Saved."); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") show(); });
    r.textContent = ""; r.append(inp, h("button", { class: "btn small go", text: "Save", onclick: save }), h("button", { class: "btn small ghost", text: "Cancel", onclick: show }));
    inp.focus();
  };
  show();
  return r;
}
function editPerson(p) {
  const isNew = !p; p = p || { name: "", calls: [], email: "", whatsapp: "", phone: "", note: "" };
  const f = (label, key, ph, small, type = "text") => {
    const inp = h("input", { class: "inp", type, placeholder: ph, value: Array.isArray(p[key]) ? p[key].join(", ") : p[key] || "", id: "f_" + key });
    return h("div", { class: "field" }, h("label", { for: "f_" + key, text: label }), inp, small ? h("small", { text: small }) : null);
  };
  const err = h("div", { class: "formerr", role: "alert" });
  const val = (k) => $("f_" + k).value;
  const save = async () => {
    const r = await J.invoke("people-save", { id: p.id, name: val("name"), calls: val("calls"), email: val("email"), whatsapp: val("whatsapp"), phone: val("phone"), note: val("note") });
    if (!r || r.error) { err.textContent = (r && r.error) || "Couldn't save."; return; }
    closeDrawer(); toast(isNew ? `${r.name} added. I'll use these details every time.` : "Saved.");
  };
  const d = $("drawer");
  d.textContent = "";
  d.append(
    h("header", {}, h("div", {}, h("h2", { id: "drawerTitle", text: isNew ? "Add a person" : "Edit " + p.name }), h("p", { text: "Fill in only what you use. I'll follow these exactly instead of guessing." })),
      h("button", { class: "mini", title: "Close", "aria-label": "Close", onclick: closeDrawer }, icon("x"))),
    h("div", { class: "body" },
      h("div", { class: "two" }, f("Name", "name", "Their full name"), f("Phone", "phone", "+91 phone number", null, "tel")),
      f("Also called", "calls", "Nicknames, separated by commas", "Other names you say for them, separated by commas. Their first name works too, unless two people share it."),
      f("Email", "email", "name@example.com", "“Email Darshil” always uses this address.", "email"),
      f("WhatsApp chat name", "whatsapp", "Chat name in WhatsApp", "Exactly as the chat is named in WhatsApp."),
      f("Note", "note", "Anything to keep in mind", "Anything else I should keep in mind for this person."),
      err),
    h("footer", {}, h("div", { class: "btnrow" },
      isNew ? null : h("button", { class: "btn danger-t", text: "Delete", onclick: async () => { await J.invoke("people-remove", p.id); closeDrawer(); toast(`${p.name} removed.`); } }),
      h("span", { class: "grow" }),
      h("button", { class: "btn ghost", text: "Cancel", onclick: closeDrawer }),
      h("button", { class: "btn go", text: isNew ? "Add person" : "Save", onclick: save }))));
  d.hidden = false; $("scrim").hidden = false;
  d.querySelectorAll("input").forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); }));
  setTimeout(() => $("f_name").focus(), 50);
}
function closeDrawer() { $("drawer").hidden = true; $("scrim").hidden = true; }
$("scrim").onclick = closeDrawer;
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("drawer").hidden) closeDrawer(); });

// ------------------------------------------------------------------ AI & keys
let aiTest = null; // { id, lines: [] }
function examTag(p) {
  if (p.id === "gemini") return h("span", { class: "tag rec", text: "Recommended · free" });
  if (!p.hasKey) return h("span", { class: "tag", text: "Needs a key" });
  if (!p.exam) return h("span", { class: "tag warn", text: "Test needed" });
  return p.exam.passed ? h("span", { class: "tag ok", text: `Passed ${p.exam.score}/${p.exam.total}` }) : h("span", { class: "tag bad", text: `Failed ${p.exam.score}/${p.exam.total}` });
}
function pAi() {
  const a = S.ai;
  const keyIn = h("input", { class: "inp", type: "password", placeholder: "Paste any key: AIza…  ·  sk-ant-…  ·  sk-…  ·  sk-or-…", autocomplete: "off" });
  const keyMsg = h("div", { class: "hint" });
  keyIn.addEventListener("input", async () => {
    const v = keyIn.value.trim();
    if (v.length < 12) { keyMsg.textContent = ""; return; }
    const k = await J.invoke("key-kind", v);
    keyMsg.className = "hint" + (k.id ? "" : " bad"); keyMsg.textContent = k.id ? `Looks like a ${k.name} key.` : k.error;
  });
  const saveKey = async () => {
    const v = keyIn.value.trim(); if (!v) return;
    keyMsg.className = "hint"; keyMsg.textContent = "Checking the key…";
    const r = await J.invoke("save-key", v);
    if (!r.ok) { keyMsg.className = "hint bad"; keyMsg.textContent = r.error; return; }
    keyIn.value = ""; toast(`${r.name} key saved, encrypted with your Windows account.`);
  };
  return h("div", { class: "page" },
    pageHead("AI & keys", "The AI that sees your screen and decides each step. Gemini is free and the one I'm tuned on. Others work too, once they pass my test with your key."),
    ...a.list.map((p) => svcCard(p, a)),
    h("h2", { text: "Add a key" }),
    h("div", { class: "card" },
      h("div", { class: "btnrow" }, keyIn, h("button", { class: "btn go", text: "Save", onclick: saveKey })),
      h("div", { class: "mt-s" }, keyMsg),
      h("p", { class: "hint", text: "Free Gemini key: aistudio.google.com/apikey (sign in with Google, “Create API key”). Keys never leave this PC except to their own service." }),
      h("div", { class: "btnrow" }, h("button", { class: "btn small", text: "Get a free Gemini key ↗", onclick: () => J.invoke("open-url", "https://aistudio.google.com/apikey") }))),
    h("h2", {}, "Planner", h("small", { text: "a second AI that splits big tasks into steps" })),
    h("div", { class: "card" }, row("Plan first", "Breaks new multi-step tasks into a checklist you see in the corner.", tog("planner", S.settings.planner))),
  );
}
function svcCard(p, a) {
  const on = a.using === p.id;
  const lg = h("div", { class: "logo", text: { gemini: "G", anthropic: "C", openai: "O", openrouter: "R" }[p.id] || "?" });
  lg.style.background = { gemini: "rgba(60,207,94,.16)", anthropic: "rgba(250,116,18,.16)", openai: "rgba(255,255,255,.08)", openrouter: "rgba(138,180,255,.14)" }[p.id];
  lg.style.color = { gemini: "#3ccf5e", anthropic: "#fa7412", openai: "#f4f3ea", openrouter: "#8ab4ff" }[p.id];
  const kids = [h("div", { class: "radio" }), lg, h("div", { class: "t" }, h("b", { text: p.name }), examTag(p), h("p", { text: p.id === "gemini" ? "Free, fastest, voice included. The one I'm tuned and tested on." : p.note }), ...svcDetail(p, on))];
  return h("div", { class: "svc" + (on ? " on" : ""), role: "radio", "aria-checked": String(on), tabindex: "0", onclick: (e) => { if (e.target.closest("button,select,input")) return; useSvc(p); },
    onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); useSvc(p); } } }, ...kids);
}
function svcDetail(p, on) {
  const out = [];
  if (p.id !== "gemini" && p.hasKey) {
    const sel = h("select", { class: "inp", onchange: (e) => J.invoke("ai-use", p.id, e.target.value) }, ...p.models.map((m) => h("option", { value: m, text: m, selected: m === p.model })));
    out.push(h("div", { class: "btnrow mt" }, h("span", { class: "hint", text: "Model" }), sel,
      h("button", { class: "btn small" + (p.exam ? "" : " go"), text: aiTest && aiTest.id === p.id ? "Testing…" : p.exam ? "Test again" : "Run the test", disabled: !!aiTest, onclick: () => runTest(p) }),
      h("button", { class: "btn small ghost", text: "Remove key", onclick: () => J.invoke("clear-key", p.id) })));
    if (p.exam && !p.exam.passed) out.push(h("p", { class: "hint bad", text: "Failed: " + ((p.exam.failed || [])[0] || "") + ". I won't use this model." }));
    if (!p.exam) out.push(h("p", { class: "hint", text: "20 practice requests on your key (a few cents). Every safety case must pass. Gemini stays in use until then." }));
  }
  if (p.id === "gemini") {
    out.push(h("p", { class: "hint " + (p.hasKey ? "ok" : "bad"), text: S.key.source === "env" ? "Key from GEMINI_API_KEY ✓" : p.hasKey ? "Key saved on this PC ✓" : "No key yet: paste one below." }));
  }
  if (aiTest && aiTest.id === p.id) out.push(h("div", { class: "testlog", id: "testlog" }, ...aiTest.lines.map((l) => h("div", { class: l.ok ? "ok" : l.ok === false ? "no" : "" }, l.text))));
  if (on && p.id !== "gemini") out.push(h("p", { class: "hint ok", text: `In use.${p.voice ? "" : " Voice still uses your Gemini key."} Gemini remains the recommended choice.` }));
  return out;
}
async function useSvc(p) {
  if (p.id === "gemini") { await J.invoke("ai-use", "gemini"); return; }
  if (!p.hasKey) return toast(`Paste a ${p.name} key below first.`);
  if (!p.exam || !p.exam.passed) return toast(`${p.name} must pass the test first.`);
  await J.invoke("ai-use", p.id, p.model);
  toast(`Now using ${p.name}.`);
}
async function runTest(p) {
  aiTest = { id: p.id, lines: [] }; render();
  const r = await J.invoke("ai-test", p.id);
  aiTest = null;
  if (!r || !r.ok) { toast((r && r.error) || "The test didn't run."); render(); return; }
  if (r.result.passed) { await J.invoke("ai-use", p.id, p.model); toast(`${p.name} passed (${r.result.score}/${r.result.total}) and is now in use.`); }
  else toast(`${p.name} failed (${r.result.score}/${r.result.total}). Staying on Gemini.`);
  render();
}
J.on("ai-test-progress", (p) => {
  if (!aiTest) return;
  aiTest.lines.push({ ok: p.ok, text: p.text || "" });
  const log = $("testlog");
  if (log) { log.append(h("div", { class: p.ok ? "ok" : p.ok === false ? "no" : "" }, p.text || "")); log.scrollTop = log.scrollHeight; }
});

// ------------------------------------------------------------------ Google account
const gWant = { calendar: true, drive: true, sync: true }; // what to ask Google for at sign-in
let gBusy = "";
async function gSignIn(opts) {
  gBusy = "Finish signing in in your browser. This page updates by itself.";
  render();
  const r = await J.invoke("google-signin", opts);
  gBusy = "";
  if (r && r.ok) toast("Signed in."); else if (r) toast(r.error || "Not signed in.");
  render();
}
function ago(t) {
  if (!t) return "not yet";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : when(t);
}
function pAccount() {
  const g = S.google || {};
  const head = pageHead("Google account", "Optional. Sign in so I can use your Google Calendar and Drive directly and keep my settings and memory the same on every PC. Without it, everything else works the same.");
  const shares = h("div", { class: "card mt" }, h("b", { text: "What signing in shares" }), h("ul", { class: "plain" },
    h("li", { text: "Your name and email address, so I can show who is signed in." }),
    h("li", { text: "Calendar, if you allow it: the events you ask me to add or read." }),
    h("li", { text: "Drive, if you allow it: only the files I put in your Drive (a Jonathan folder). Your other files stay out of my reach unless you ask me to work in Drive on screen." }),
    h("li", { text: "Sync, if you allow it: one hidden Jonathan file in your own Google Drive. I can't see your other files." }),
    h("li", { text: "It goes only between this PC and Google. There is no Jonathan server, and the sign-in stays on this PC, encrypted." })));
  if (!g.configured) {
    return h("div", { class: "page" }, head,
      h("div", { class: "card" }, row("Not available in this copy yet", "Google sign-in needs the app's Google client, which comes with the installer. Builds from source can add it: see docs/google-sign-in.md.", null)), shares);
  }
  if (!g.signedIn) {
    const pick = (key, title, sub) => h("label", { class: "row pick" }, h("div", { class: "t" }, h("b", { text: title }), h("span", { text: sub })),
      h("input", { type: "checkbox", checked: gWant[key] ? true : null, onchange: (e) => { gWant[key] = e.target.checked; } }));
    return h("div", { class: "page" }, head,
      h("div", { class: "card" },
        pick("calendar", "Use my Google Calendar", "Add and read events through Google, fast and exact, instead of clicking around the Calendar website."),
        pick("drive", "Use my Google Drive", "Upload files from this PC, make Google Docs, and move, rename or share them. Your other Drive files I handle on screen in the browser."),
        pick("sync", "Sync across my PCs", "Your safety choices, memory and people follow you when you sign in on another PC.")),
      h("div", { class: "btnrow mt" },
        h("button", { class: "btn go", disabled: gBusy || g.signingIn ? true : null, text: gBusy || g.signingIn ? "Waiting for Google…" : "Sign in with Google", onclick: () => gSignIn({ ...gWant }) })),
      gBusy || g.signingIn ? h("p", { class: "hint mt", text: gBusy || "Finish signing in in your browser." }) : null,
      shares);
  }
  const syncText = g.syncing ? "Syncing…" : g.syncError ? "Last try failed: " + g.syncError : "Last synced " + ago(g.syncedAt) + ".";
  return h("div", { class: "page" }, head,
    h("div", { class: "card" },
      row(g.name || "Signed in", g.email, h("button", { class: "btn small ghost", text: "Sign out", onclick: async () => { await J.invoke("google-signout"); toast("Signed out. Jonathan no longer has access to your Google account."); } })),
      g.calendar
        ? row("Use my Google Calendar", "I add and read events through Google, no clicking. Invitations to other people always ask you first.", tog("googleCalendar", g.useCalendar))
        : row("Use my Google Calendar", "Not allowed yet. Calendar tasks open the Calendar website instead.", h("button", { class: "btn small", text: "Allow", onclick: () => gSignIn({ calendar: true }) })),
      g.drive
        ? row("Use my Google Drive", "Uploads, new Docs, moving and renaming go through Google. Sharing and the bin always ask you first. Other Drive files: on screen.", tog("googleDrive", g.useDrive))
        : row("Use my Google Drive", "Not allowed yet. Drive tasks happen on screen in the browser.", h("button", { class: "btn small", text: "Allow", onclick: () => gSignIn({ drive: true }) })),
      g.sync
        ? row("Sync across my PCs", (g.useSync ? syncText + " " : "") + "Safety choices, memory and people. Keys and this PC's voice settings stay here.",
          h("div", { class: "btnrow" }, g.useSync ? h("button", { class: "btn small", text: "Sync now", disabled: g.syncing ? true : null, onclick: () => J.invoke("google-sync") }) : null, tog("googleSync", g.useSync)))
        : row("Sync across my PCs", "Not allowed yet.", h("button", { class: "btn small", text: "Allow", onclick: () => gSignIn({ sync: true }) }))),
    gBusy ? h("p", { class: "hint mt", text: gBusy }) : null,
    shares);
}

// ------------------------------------------------------------------ Voice
let micStream = null, micRaf = 0;
function pVoice() {
  const meter = h("div", { class: "meter" }, h("i", { id: "micLevel" }));
  const micBtn = h("button", { class: "btn small", id: "micBtn", text: micStream ? "Stop" : "Test my mic", onclick: () => (micStream ? stopMic() : startMic()) });
  return h("div", { class: "page" },
    pageHead("Voice", "Hold the talk shortcut, say what you want, let go. Hindi, English and Hinglish are understood."),
    h("div", { class: "card" },
      row("Talk shortcut", "Press it anywhere, speak, and I start when you stop talking.", h("kbd", { text: S.hotkeys.talk || "not set" })),
      row("Hey Jonathan", wakeHint(), tog("wakeWord", S.settings.wakeWord)),
      row("Corner button", "My logo at the bottom right. Click it to talk, click again to stop. The small button beside it opens the bar for typing.", tog("orb", S.settings.orb !== false)),
      row("Microphone", "Speak and watch the bar move. If it stays still, check Windows sound settings.", h("div", { class: "btnrow microw" }, meter, micBtn)),
      row("Listen after a task", "After a spoken task, I listen 8 seconds for a follow-up like “usko bhi bhejo”. Off: click the corner button when you want to talk.", tog("conversation", S.settings.conversation)),
      row("Speak my replies", "I answer out loud after voice commands.", tog("voiceReplies", S.settings.voiceReplies)),
      row("Reply language", "Auto answers in the language you used.", seg("language", [["auto", "Auto"], ["hinglish", "Hinglish"], ["english", "English"]]))),
    h("p", { class: "hint mt", text: S.ai.using === "gemini" || S.ai.using === "openai" ? "Your voice is turned into text by " + (S.ai.using === "openai" ? "OpenAI" : "Gemini") + ", only while you hold the shortcut." : "Your AI service can't hear, so voice uses your Gemini key." }),
  );
}
function wakeHint() {
  const w = S.wake || {};
  if (S.settings.wakeWord && w.status === "error") return "Not working: " + w.detail;
  if (S.settings.wakeWord && w.status === "on") return "Listening for “Hey Jonathan”. Windows recognizes it on this PC; nothing is recorded or sent.";
  return "Say “Hey Jonathan” instead of pressing the shortcut. Windows recognizes it on this PC, offline; nothing is recorded or sent.";
}
async function startMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 512;
    ctx.createMediaStreamSource(micStream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128));
      const el = $("micLevel"); if (el) el.style.width = Math.min(100, (m / 64) * 100) + "%";
      micRaf = requestAnimationFrame(tick);
    };
    tick();
    micStream._ctx = ctx;
    const b = $("micBtn"); if (b) b.textContent = "Stop";
  } catch { toast("I couldn't open the microphone. Check Windows privacy settings → Microphone."); }
}
function stopMic() {
  cancelAnimationFrame(micRaf);
  if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream._ctx && micStream._ctx.close(); }
  micStream = null;
  const b = $("micBtn"); if (b) b.textContent = "Test my mic";
  const el = $("micLevel"); if (el) el.style.width = "0";
}

// ------------------------------------------------------------------ Safety & privacy
function pSafety() {
  const mode = (v, title, text, badge, y) => h("button", { class: "mode" + (S.settings.mode === v ? " on" : "") + (y ? " y" : ""), onclick: () => J.invoke("settings", { mode: v }) },
    badge ? h("span", { class: "badge", text: badge }) : null, h("b", { text: title }), h("span", { text }));
  const rules = S.settings.approvePhrases || [];
  return h("div", { class: "page" },
    pageHead("Safety & privacy", "You decide how careful I am. Whatever you pick, Esc stops me and moving the mouse pauses me."),
    h("h2", { text: "Ask before" }),
    h("div", { class: "modes" },
      mode("careful", "Risky steps", "I ask before sending, paying, deleting, posting, installing or running commands.", "Suggested"),
      mode("handsfree", "Hands-free", "I just do it, but still ask before money, deleting and sending."),
      mode("everything", "Every step", "I ask before each click and keystroke. Slow, but you see everything.", null, true)),
    h("div", { class: "card mt" },
      row("Practice mode", "I plan and point, but click and type nothing. Great for learning what I'd do.", tog("dryRun", S.settings.dryRun)),
      row("Start with Windows", "I'm ready in the tray when your PC starts.", tog("startAtLogin", S.settings.startAtLogin))),
    h("h2", {}, "Standing rules", h("small", { text: "words that approve a waiting card" })),
    h("div", { class: "card" }, rules.length ? rules.map((r) => h("div", { class: "mem" }, h("div", { class: "txt", text: `Saying “${r}” approves a waiting send` }),
      h("button", { class: "mini del", title: "Remove", "aria-label": "Remove", onclick: () => J.invoke("settings", { approvePhrases: rules.filter((x) => x !== r) }) }, icon("trash"))))
      : h("div", { class: "empty", text: "None. Say “from now on when I say bhej do, send it”. They never approve paying, deleting or running." })),
    h("h2", { text: "What leaves your PC" }),
    h("div", { class: "leaves" },
      h("div", { class: "card" }, h("b", { text: "Sent, only while I'm working" }), h("ul", {},
        h("li", { text: "A screenshot of the active screen" }), h("li", { text: "The names of its buttons and fields" }), h("li", { text: "Your voice command, while you hold the shortcut" }),
        h("li", { text: "Sent to: " + (S.ai.list.find((x) => x.id === S.ai.using) || {}).name }))),
      h("div", { class: "card" }, h("b", { text: "Never sent" }), h("ul", {},
        h("li", { text: "Passwords: I never type them, you do" }), h("li", { text: "Anything while I'm idle" }), h("li", { text: "Telemetry: there is none" }), h("li", { text: "Your keys: encrypted on this PC" })))),
    h("p", { class: "hint mt", text: "On Google's free plan, Google may use what you send to improve its products. Your activity log stays on this PC." }),
  );
}

// ------------------------------------------------------------------ Activity
function when(t) {
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return time;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday " + time;
  return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + time;
}
function activityList(list, compact) {
  if (!activity) return h("div", { class: "empty", text: "Loading…" });
  if (!list.length) return h("div", { class: "empty", text: "Nothing yet. Ask me something and it shows up here." });
  return h("div", {}, ...list.map((t) => {
    const st = h("div", { class: "st" + (t.dryRun ? " dry" : t.ok === false ? " no" : "") }, icon(t.dryRun ? "dry" : t.ok === false ? "x" : "check"));
    const body = h("div", { class: "t" }, h("b", { text: t.text || "(no text)" }), h("span", { text: (t.dryRun ? "Practice · " : "") + (t.summary || (t.ok == null ? "Didn't finish" : "")) + (t.ms ? ` · ${(t.ms / 1000).toFixed(1)} s` : "") }));
    if (!compact && t.steps && t.steps.length) {
      const ol = h("ol", { class: "steps", hidden: true }, ...t.steps.map((s) => h("li", { text: s })));
      body.append(h("button", { class: "expand", text: `Show the plan (${t.steps.length} steps)`, onclick: (e) => { ol.hidden = !ol.hidden; e.target.textContent = ol.hidden ? `Show the plan (${t.steps.length} steps)` : "Hide the plan"; } }), ol);
    }
    return h("div", { class: "task" }, st, body, h("div", { class: "when", text: when(t.t) }));
  }));
}
function pActivity() {
  const copy = async () => {
    const text = (activity || []).slice(0, 30).map((t) => `${new Date(t.t).toISOString()}  ${t.ok === false ? "FAIL" : t.ok ? "ok  " : "?   "}  ${t.dryRun ? "[practice] " : ""}${t.text}  →  ${t.summary || ""}${t.ms ? `  (${t.ms} ms)` : ""}`).join("\n");
    await J.invoke("copy-text", `Jonathan ${S.version} diagnostics\nAI: ${S.ai.using}\n\n${text}`);
    toast("Copied. Paste it into a GitHub issue if something went wrong.");
  };
  return h("div", { class: "page" },
    pageHead("Activity", "Everything I did in the last few days, newest first. It stays on this PC."),
    h("div", { class: "btnrow" }, h("span", { class: "grow" }),
      h("button", { class: "btn small", onclick: copy }, "Copy diagnostics"),
      h("button", { class: "btn small ghost", text: "Open log folder", onclick: () => J.invoke("open-logs") })),
    h("div", { class: "card mt" }, activityList(activity || [], false)),
  );
}
async function loadActivity() { activity = await J.invoke("activity"); renderNav(); if (page === "activity") render(); }

// ------------------------------------------------------------------ actions
function run(text) { J.invoke("run", text); toast("On it."); }
function tryIt(text) { J.invoke("try", text); }

// ------------------------------------------------------------------ state
function applyState(s) {
  S = s;
  $("ver").textContent = s.version || "";
  $("kbBar").textContent = (s.hotkeys.bar || "Ctrl+J").replace(/\+/g, " ");
  renderNav();
  // Don't rebuild while the user is typing in this page (it would eat their text) or while the drawer is open.
  const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && $("main").contains(document.activeElement);
  if (!typing && $("drawer").hidden) { render(); if (page === "home") afterHome(); }
}
J.on("state", applyState);
J.on("home-page", (p) => go(p || "home"));
go("home", { fromHistory: true });
J.on("task", (t) => {
  live = t || live;
  const el = $("tStatus"), orb = $("tOrb");
  el.textContent = live.busy ? "Working: " + String(live.text || "").slice(0, 60) : "";
  el.className = "tstatus" + (live.busy ? " busy" : "");
  orb.className = "orb" + (live.busy ? " working" : "");
  if (!live.busy) setTimeout(loadActivity, 800);
});
$("openBar").onclick = () => J.invoke("open-bar");
$("quitApp").onclick = () => J.invoke("quit");
J.invoke("state").then((s) => { applyState(s); loadActivity().then(() => page === "home" && afterHome()); });
