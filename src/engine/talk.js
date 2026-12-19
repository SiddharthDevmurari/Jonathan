// Jonathan talking back (like Skydive): a short spoken sentence in a box beside the cursor, often with picks
// ("Here Comes the Sun — The Beatles"). This turns the user's pick ("the second one", "ok, Let It Be", a click)
// into the request that does it ("play let it be the beatles on spotify").
"use strict";
// agent.js loads skill-runner.js, which loads this file: fetch pickOption lazily to avoid a require cycle.
const pickOption = (...x) => require("./agent").pickOption(...x);

const THEN = ["play", "open", "search", "none"];

/** Is the Spotify desktop app installed? (from the start-menu app index) */
function hasSpotify(apps) {
  return (apps || []).some((x) => /^spotify\b/i.test(String((x && x.name) || "")));
}

/** Leading words that don't name the pick: "ok play the", "haan wahi", "I'd like to listen to". */
const FILLER = /^(ok(ay)?|okk+|haan|ha|yes|yeah|yep|sure|so|then|please|plz|achha|acha|theek hai|thik hai|wahi|vo|woh|play|chalao|bajao|lagao|laga do|chala do|open|kholo|i'?d like to|i would like to|i like to|i want to|let'?s|listen to|listen|hear|sunao|sun|the|number|no\.?|option|wala|wali)\s+/i;

function stripFiller(text) {
  let t = String(text || "").trim().replace(/[.!?]+$/, "");
  for (let i = 0; i < 8; i++) { const n = t.replace(FILLER, ""); if (n === t) break; t = n; }
  return t;
}

/** Which offered option the text picks, or -1. */
function matchPick(text, options) {
  if (!options || !options.length) return -1;
  const t = stripFiller(text);
  if (!t) return -1;
  const i = pickOption(t, options);
  return i >= 0 ? i : pickOption(text, options);
}

/** The words to search for: "Here Comes the Sun — The Beatles" → "here comes the sun the beatles". */
function query(option) {
  return String(option || "").replace(/\s+[—–-]\s+|\s+by\s+/gi, " ").replace(/["“”'‘’()]/g, "").replace(/\s+/g, " ").trim();
}

/** The request that carries out a pick. */
function requestFor(option, then, { spotify = false } = {}) {
  const q = query(option);
  switch (then) {
    case "play": return `play ${q} on ${spotify ? "spotify" : "youtube"}`;
    case "open": return `open ${q}`;
    case "search": return `search ${q}`;
    default: return `tell me more about ${q}`;
  }
}

/** If the text picks one of the offered options, the request to run instead; else null. */
function pick(text, state, opts = {}) {
  if (!state || !state.options || !state.options.length) return null;
  const i = matchPick(text, state.options);
  if (i < 0) return null;
  return { index: i, option: state.options[i], text: requestFor(state.options[i], state.then, opts) };
}

module.exports = { THEN, hasSpotify, stripFiller, matchPick, query, requestFor, pick };
