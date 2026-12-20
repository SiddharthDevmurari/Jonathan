// What "Sync across PCs" carries, and how two copies are merged. The copy lives in a hidden app folder of the
// user's own Google Drive (google.js); nothing goes to any server of ours.
//   - settings: only how Jonathan behaves (safety mode, replies, language, standing rules…), never keys, never
//     things that belong to one PC (microphone, wake word, corner button, start with Windows, hotkeys).
//   - memory: the facts the user asked Jonathan to remember.
//   - people: the "this name means this exact email/chat" rules.
// Each part keeps the time it last changed; the newer copy of a part wins. The first sync on a PC adds both
// sides together instead, so signing in on a second PC never wipes what the first one had.
"use strict";

const SECTIONS = ["settings", "memory", "people"];
const SETTINGS_KEYS = ["mode", "voiceReplies", "conversation", "language", "approvePhrases", "planner", "marks"];

/** Only known settings with sane values: the synced copy is data, never trusted blindly. */
function cleanSettings(o) {
  const out = {};
  if (!o || typeof o !== "object") return out;
  if (["careful", "handsfree", "everything"].includes(o.mode)) out.mode = o.mode;
  if (["auto", "hinglish", "english"].includes(o.language)) out.language = o.language;
  for (const k of ["voiceReplies", "conversation", "planner", "marks"]) if (typeof o[k] === "boolean") out[k] = o[k];
  if (Array.isArray(o.approvePhrases)) out.approvePhrases = o.approvePhrases.filter((p) => typeof p === "string" && p.trim() && p.length <= 40).slice(0, 30);
  return out;
}

function cleanMemory(list) {
  return Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === "string").map((x) => x.trim().slice(0, 300)).filter(Boolean))].slice(-100) : [];
}

/** This PC's copy, ready to upload. */
function snapshot(store) {
  const pick = (o) => Object.fromEntries(SETTINGS_KEYS.filter((k) => k in o).map((k) => [k, o[k]]));
  return {
    v: 1,
    settings: { at: store.stamp("settings"), data: pick(store.settings) },
    memory: { at: store.stamp("memory"), data: store.memory.slice() },
    people: { at: store.stamp("people"), data: store.people.map((p) => ({ ...p })) },
  };
}

const lower = (s) => String(s || "").trim().toLowerCase();
const namesOf = (p) => [p.name, ...(Array.isArray(p.calls) ? p.calls : [])].map(lower).filter(Boolean);

/**
 * What to do with a local and a remote copy.
 * @returns {{apply: Object<string, {data:any, at:number}>, push: boolean}}  parts to write on this PC, and
 *          whether the merged result should be uploaded.
 */
function merge(local, remote, { first = false } = {}) {
  const apply = {};
  let push = !remote;
  if (!remote) return { apply, push: true };
  for (const s of SECTIONS) {
    const l = local[s] || { at: 0, data: null }, r = remote[s];
    if (!r || r.data == null) { push = true; continue; }
    if (first) {
      // Add both PCs together; the cloud copy wins where they disagree.
      const at = Math.max(l.at || 0, r.at || 0, 1);
      if (s === "settings") apply.settings = { at, data: { ...cleanSettings(l.data), ...cleanSettings(r.data) } };
      if (s === "memory") apply.memory = { at, data: cleanMemory([...(r.data || []), ...(l.data || [])]) };
      if (s === "people") {
        const remotePeople = Array.isArray(r.data) ? r.data.filter((p) => p && p.name) : [];
        const taken = new Set(remotePeople.flatMap(namesOf));
        const extra = (l.data || []).filter((p) => !namesOf(p).some((n) => taken.has(n)));
        apply.people = { at, data: [...remotePeople, ...extra] };
      }
      push = true;
      continue;
    }
    if ((r.at || 0) > (l.at || 0)) apply[s] = { at: r.at, data: s === "settings" ? cleanSettings(r.data) : s === "memory" ? cleanMemory(r.data) : r.data };
    else if ((l.at || 0) > (r.at || 0)) push = true;
  }
  return { apply, push };
}

module.exports = { SECTIONS, SETTINGS_KEYS, cleanSettings, cleanMemory, snapshot, merge };
