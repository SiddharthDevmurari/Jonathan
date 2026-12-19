// One key table for the validator AND the prompt, so they can never disagree.
"use strict";

const MODIFIERS = {
  ctrl: 0x11, control: 0x11, ctl: 0x11, cmd: 0x11, primary: 0x11,
  shift: 0x10,
  alt: 0x12, option: 0x12,
  win: 0x5b, windows: 0x5b, meta: 0x5b, super: 0x5b, start: 0x5b,
};

const KEYS = {
  enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b, tab: 0x09, space: 0x20, spacebar: 0x20,
  backspace: 0x08, delete: 0x2e, del: 0x2e, insert: 0x2d, ins: 0x2d,
  home: 0x24, end: 0x23, pageup: 0x21, pgup: 0x21, pagedown: 0x22, pgdn: 0x22,
  up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  arrowup: 0x26, arrowdown: 0x28, arrowleft: 0x25, arrowright: 0x27,
  capslock: 0x14, printscreen: 0x2c, prtsc: 0x2c, contextmenu: 0x5d, apps: 0x5d,
  volumeup: 0xaf, volumedown: 0xae, volumemute: 0xad, mute: 0xad,
  playpause: 0xb3, nexttrack: 0xb0, prevtrack: 0xb1, previoustrack: 0xb1, mediastop: 0xb2,
  plus: 0xbb, equals: 0xbb, "=": 0xbb, minus: 0xbd, "-": 0xbd, comma: 0xbc, ",": 0xbc,
  period: 0xbe, dot: 0xbe, ".": 0xbe, slash: 0xbf, "/": 0xbf, semicolon: 0xba, ";": 0xba,
  quote: 0xde, "'": 0xde, backtick: 0xc0, grave: 0xc0, "`": 0xc0,
  "[": 0xdb, "]": 0xdd, backslash: 0xdc, "\\": 0xdc,
};
for (let i = 0; i < 26; i++) KEYS[String.fromCharCode(97 + i)] = 0x41 + i;
for (let i = 0; i <= 9; i++) KEYS[String(i)] = 0x30 + i;
for (let i = 1; i <= 24; i++) KEYS["f" + i] = 0x6f + i;

// Words people say that mean one key name.
const SPOKEN = [
  [/\bpage up\b/g, "pageup"], [/\bpage down\b/g, "pagedown"], [/\bcaps lock\b/g, "capslock"],
  [/\bprint screen\b/g, "printscreen"], [/\bvolume up\b/g, "volumeup"], [/\bvolume down\b/g, "volumedown"],
  [/\bvolume mute\b/g, "volumemute"], [/\bplay pause\b/g, "playpause"], [/\bnext track\b/g, "nexttrack"],
  [/\bprevious track\b/g, "prevtrack"], [/\bwindows key\b/g, "win"], [/\bcontrol\b/g, "ctrl"],
  [/\barrow (up|down|left|right)\b/g, "$1"], [/\b(up|down|left|right) arrow\b/g, "$1"],
];

/** Parse "ctrl+shift+t", "win", "alt f4", "ctrl++" → { vks, label } or { error }. */
function parseChord(input) {
  let s = String(input || "").trim().toLowerCase();
  if (!s) return { error: "No keys given." };
  for (const [re, to] of SPOKEN) s = s.replace(re, to);
  s = s.replace(/\+\+$/, "+plus").replace(/^\+$/, "plus");
  const parts = (s.includes("+") ? s.split("+") : s.split(/\s+/)).map((p) => p.trim()).filter(Boolean);
  const mods = [];
  let key = null;
  for (const p of parts) {
    if (p in MODIFIERS) {
      const vk = MODIFIERS[p];
      if (!mods.includes(vk)) mods.push(vk);
    } else if (p in KEYS) {
      if (key !== null) return { error: `Only one non-modifier key per chord ("${input}"). Send two press_keys steps instead.` };
      key = KEYS[p];
    } else {
      return { error: `Unknown key "${p}" in "${input}". ${KEY_HELP}` };
    }
  }
  if (key === null && mods.length === 0) return { error: `No keys in "${input}".` };
  if (mods.length > 4) return { error: "Too many modifiers." };
  // A lone modifier is allowed: "win" opens Start, "alt" focuses a menu bar.
  const vks = key === null ? mods : [...mods, key];
  return { vks, label: parts.join("+") };
}

const KEY_HELP =
  "Keys: modifiers ctrl, shift, alt, win (alone 'win' opens Start); a-z, 0-9, f1-f24, enter, esc, tab, space, " +
  "backspace, delete, insert, home, end, pageup, pagedown, up, down, left, right, printscreen, contextmenu, " +
  "volumeup, volumedown, volumemute, playpause, nexttrack, prevtrack, plus, minus, comma, period, slash, " +
  "semicolon, quote, backtick, [, ], backslash. Join with + (e.g. ctrl+shift+t, alt+f4, win+d).";

module.exports = { parseChord, KEY_HELP, KEYS, MODIFIERS };
