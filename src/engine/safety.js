// Safety gate: every action is classified locally before it runs.
//   deny    → never done (passwords, dangerous terminal commands, odd URL schemes)
//   confirm → the user approves first (send, pay, delete, post, install, run, account, close)
//   allow   → runs
// The model's "effect" can only ADD caution. Hands-free mode skips nothing on the floor list.
"use strict";

const KIND_WORDS = {
  send: /\b(send|reply|forward|bhej(o|na|do|en|ein|iye)?)\b|भेज/i,
  pay: /\b(pay|payment|buy|purchase|checkout|check out|place order|order now|book now|subscribe|donate|transfer money|upi|confirm payment|bhugtan)\b|भुगतान|खरीद/i,
  delete: /\b(delete|remove|trash|discard|erase|uninstall|clear all|empty recycle bin|permanently|hata(o|do)?|mita(o|do)?)\b|मिटा|हटा|डिलीट/i,
  post: /\b(post|publish|tweet|submit|upload|share now|go live)\b/i,
  install: /\b(install|update now|restart now|run as administrator|yes, allow)\b/i,
  account: /\b(sign out|log out|logout|change password|reset password|factory reset|format|deactivate|close account)\b/i,
};
// Harmless look-alikes.
const HARMLESS = /\b(orders|order by|sort by|send feedback|sent items|post(s|ed)? by|posts|deleted items|remove filter|clear search)\b/i;

const MESSENGER_PROC = /^(whatsapp|whatsapp\.root|telegram|slack|teams|ms-teams|discord|signal|skype|outlook|olk|thunderbird|messenger|instagram|zoom|hxoutlook)$/i;
const MESSENGER_TITLE = /\b(whatsapp|gmail|outlook|messenger|instagram|telegram|slack|discord|linkedin|microsoft teams|inbox|compose|new message|x\.com|twitter)\b/i;
const BROWSER_PROC = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)$/i;
const TERMINAL_PROC = /^(windowsterminal|cmd|powershell|pwsh|conhost|openconsole|wsl|bash|putty|mintty|alacritty|wezterm-gui)$/i;
const DANGEROUS = /(\brm\s+-[a-z]*r|\bdel\s+\/[sq]|\brmdir\s+\/s|\bformat\s+[a-z]:|remove-item\b.*-recurse|\breg\s+delete|\bshutdown\b|\bbcdedit|\bdiskpart|\bcipher\s+\/w|set-mppreference|add-mppreference|disable-?defender|\bcurl\b.*\|\s*(sh|bash|iex)|\biwr\b.*\|\s*iex|invoke-expression|\bnet\s+user\b|\bicacls\b.*\/grant|\btakeown\b|\bvssadmin\b.*delete|\bsudo\b)/i;

// Voice may approve these. Money, deletion, running commands, installs and accounts need a click.
const VOICE_OK = new Set(["send", "post", "close"]);
// Asked in every mode. Hands-free only drops "close".
const FLOOR = new Set(["send", "pay", "delete", "post", "install", "run", "account"]);

function wordKind(text) {
  const t = String(text || "");
  if (!t || HARMLESS.test(t)) return null;
  for (const [kind, re] of Object.entries(KIND_WORDS)) if (re.test(t)) return kind;
  return null;
}

function isMessenger(win) {
  if (!win) return false;
  if (MESSENGER_PROC.test(win.process || "")) return true;
  return BROWSER_PROC.test(win.process || "") && MESSENGER_TITLE.test(win.title || "");
}
const isTerminal = (win) =>
  !!win && (TERMINAL_PROC.test(win.process || "") || (win.class === "#32770" && /^run$/i.test(win.title || "")));

/**
 * @param {string} name tool name
 * @param {object} a validated args (press_keys has a.vks / a.label)
 * @param {object} ctx { window, focus, target:{role,name}, mode: 'careful'|'handsfree' }
 * @returns {{verdict:'allow'|'confirm'|'deny', kind?:string, reason?:string, voiceOk?:boolean}}
 */
function classify(name, a, ctx = {}) {
  const win = ctx.window || {};
  const focus = ctx.focus || null;
  const target = ctx.target || null;
  let kind = null;
  let reason = "";

  const deny = (k, r) => ({ verdict: "deny", kind: k, reason: r });

  switch (name) {
    case "open_url":
      if (!/^(https?:|mailto:|ms-settings:|whatsapp:|spotify:|tel:|ms-windows-store:|msteams:|zoommtg:|ms-photos:|ms-clock:|ms-calculator:|microsoft-edge:)/i.test(a.url))
        return deny("run", "That kind of link is not allowed.");
      if (/^whatsapp:\/\/send\b.*[?&]text=/i.test(a.url)) { kind = "send"; reason = "Opens WhatsApp with a message ready"; }
      break;

    case "open_file":
      if (a.path && /\.(exe|msi|bat|cmd|ps1|vbs|vbe|js|jse|wsf|scr|com|reg|hta|cpl|msc|jar)$/i.test(a.path)) { kind = "run"; reason = "Opens a program or script"; }
      break;

    case "type_text": {
      const intoPassword = (focus && focus.password) || (target && target.role === "password");
      if (intoPassword) return deny("account", "I never type passwords. Please type it yourself.");
      if (isTerminal(win)) {
        if (DANGEROUS.test(a.text)) return deny("run", "That terminal command could damage this PC, so I won't type it.");
        kind = "run";
        reason = "Typing into a terminal";
      } else if ((a.press_enter || /\n/.test(a.text)) && isMessenger(win)) {
        kind = "send";
        reason = "Pressing Enter here sends the message";
      } else if (a.press_enter && focus && wordKind(focus.name)) {
        kind = wordKind(focus.name);
      }
      break;
    }

    case "press_keys": {
      const l = (a.label || "").toLowerCase();
      const vks = a.vks || [];
      const key = vks[vks.length - 1];
      const has = (vk) => vks.includes(vk);
      if (l === "alt+f4" || /^ctrl\+(shift\+)?w$/.test(l) || l === "ctrl+q") { kind = "close"; reason = "Closes a window or tab"; }
      else if (key === 0x0d && has(0x11)) { kind = "send"; reason = "Ctrl+Enter usually sends"; }
      else if (key === 0x2e && has(0x10)) { kind = "delete"; reason = "Shift+Delete deletes permanently"; }
      else if (key === 0x2e && /^explorer$/i.test(win.process || "")) { kind = "delete"; reason = "Delete in File Explorer"; }
      else if (key === 0x0d && vks.length === 1) {
        if (isTerminal(win)) { kind = "run"; reason = "Enter runs the command"; }
        else if (focus && /button|menuitem|hyperlink/.test(focus.role || "") && wordKind(focus.name)) { kind = wordKind(focus.name); reason = `Enter presses "${focus.name}"`; }
        else if (isMessenger(win) && (!focus || /edit|document|text|pane|group|custom/.test(focus.role || ""))) { kind = "send"; reason = "Enter sends the message"; }
      } else if (key === 0x56 && has(0x11) && isTerminal(win)) { kind = "run"; reason = "Pasting into a terminal"; }
      break;
    }

    case "click": {
      const n = (target && target.name) || "";
      const k = wordKind(n) || wordKind(a.target);
      if (k) { kind = k; reason = `Clicks "${n || a.target}"`; }
      if (!kind && isMessenger(win) && /^send$/i.test((a.target || "").trim())) { kind = "send"; reason = "Clicks Send"; }
      break;
    }
  }

  if (a.effect && a.effect !== "none" && !kind) { kind = a.effect; reason = reason || `This step will ${a.effect}`; }
  if (!kind) return { verdict: "allow" };
  const mode = ctx.mode || "careful";
  const ask = mode === "everything" || FLOOR.has(kind) || (mode === "careful" && kind === "close");
  return ask ? { verdict: "confirm", kind, reason, voiceOk: VOICE_OK.has(kind) } : { verdict: "allow", kind };
}

/** "haan" / "nahi" → true / false / null (not an answer). */
/** "Yes" / "no" / null from a spoken or typed answer. extra = the user's own approve words (standing rules). */
function voiceAnswer(text, extra = []) {
  const t = String(text || "").toLowerCase().replace(/[.!?,]/g, " ").replace(/\s+/g, " ").trim();
  for (const w of extra || []) { const p = String(w || "").toLowerCase().trim(); if (p && (t === p || t.startsWith(p + " "))) return true; }
  if (/^(no|nope|nahi|nahin|nai|mat|mat karo|cancel|ruko|stop|rehne do|don'?t|na)\b/.test(t) || /नहीं|मत/.test(t)) return false;
  if (/^(yes|yeah|yep|haan|haa|han|ha|ji|ji haan|ok|okay|theek hai|thik hai|kar do|bhej do|send it|go ahead|allow|sure|done|confirm)\b/.test(t) || /हाँ|हां/.test(t)) return true;
  return null;
}

module.exports = { classify, voiceAnswer, wordKind, isMessenger, isTerminal, FLOOR, VOICE_OK };
